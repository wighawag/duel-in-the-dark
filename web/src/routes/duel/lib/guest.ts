import {get, writable, type Readable} from 'svelte/store';
import type {Context} from '#lib/context/types.js';
import {InsufficientFundsError} from '#lib/core/transaction/index.js';
import {createBalanceCheckStore} from '#lib/core/transaction/balance-check-store.js';
import {claimViaApi} from '#lib/core/ui/faucet/faucet-actions.js';
import {isRegistered} from '#lib/onchain/delegation.js';
import {submitRegistration} from '#lib/ui/delegation/register-delegate.js';
import {receiptOf} from './receipt';
import {registrationRequest} from '#lib/ui/delegation/registration.js';

/**
 * PLAYING WITHOUT A WALLET, on a chain whose money is worth nothing.
 *
 * A player's first action needs an account, gas, and this browser's signer
 * allowed to act for the account. Where money is real each is the player's
 * decision, and the app asks. Here there is nothing to decide, so `ensure` does
 * all three in silence: it signs in with the burner wallet (a key kept in this
 * browser, which never prompts), asks a faucet without a captcha for gas, and
 * registers the signer from the account itself, forwarding it half of the gas.
 *
 * ONLY WHERE THE BUILD SAYS SO, by naming that faucet (PUBLIC_GUEST_FAUCET_API).
 */
export type GuestStep = 'idle' | 'account' | 'funding' | 'authorising';

export type Guest = Readable<GuestStep> & {
	/** Makes this browser able to play; at once when it already is. */
	ensure(): Promise<void>;
	/**
	 * Signs in the player this browser already has, if its session is gone (it
	 * came by a private link, see ./private-link): their matches then show
	 * without waiting for a first action.
	 */
	resume(): Promise<void>;
	/**
	 * What a send is checked with instead of the app's own check, whose dialog
	 * opens on every action. This one shows nothing: a guest cannot buy gas, so
	 * running out is an error the page tells, and the next action gets more.
	 */
	balanceCheck: Context['balanceCheck'];
};

export type GuestDeps = Pick<
	Context,
	| 'connection'
	| 'signInChoice'
	| 'accountExecutor'
	| 'signerExecutor'
	| 'accountBalance'
	| 'signerBalance'
	| 'delegation'
	| 'deployments'
	| 'publicClient'
	| 'gasFee'
>;

/** Said to the player as it is. */
export class GuestError extends Error {
	override name = 'GuestError';
}

/** The gas a player should hold: this many proven actions, at twice today's price. */
const ACTIONS = 20n;
const GAS_PER_ACTION = 4_000_000n;

const BURNER_RDNS = 'app.etherplay.burner-wallet';

type Announced = {
	info: {name: string; rdns: string};
	provider: {
		request(args: {method: string}): Promise<unknown>;
	};
};

export type GuestWallet = {name: string; address: `0x${string}`};

/** The burner wallet's name and first account, asked over EIP-6963. */
export async function findBurner(target: Window): Promise<GuestWallet> {
	let found: Announced | undefined;
	const listen = (event: Event) => {
		const {detail} = event as CustomEvent<Announced>;
		if (detail?.info?.rdns === BURNER_RDNS) found ??= detail;
	};
	target.addEventListener('eip6963:announceProvider', listen);
	target.dispatchEvent(new Event('eip6963:requestProvider'));
	target.removeEventListener('eip6963:announceProvider', listen);
	if (!found) throw new GuestError('This page cannot make an account for you.');
	const accounts = (await found.provider.request({
		method: 'eth_requestAccounts',
	})) as `0x${string}`[];
	// Naming the account keeps the connection from offering a choice of ten.
	return {name: found.info.name, address: accounts[0]};
}

export function createGuest(params: {
	deps: GuestDeps;
	/** The faucet's API, resolved for this page. */
	faucetApi: string;
	findWallet?: () => Promise<GuestWallet>;
	claim?: typeof claimViaApi;
	/** before asking again a faucet that said no: it serves an address at a time */
	wait?: () => Promise<void>;
}): Guest {
	const {deps, faucetApi, claim = claimViaApi} = params;
	const findWallet = params.findWallet ?? (() => findBurner(window));
	const wait =
		params.wait ??
		(() =>
			// not all at the same moment: friends on one network start together
			new Promise<void>((resolve) =>
				setTimeout(resolve, 2_500 + Math.random() * 4_000),
			));
	const {subscribe, set} = writable<GuestStep>('idle');

	let signingIn: Promise<void> | undefined;
	function signIn() {
		return (signingIn ??= signInOnce().finally(() => (signingIn = undefined)));
	}

	async function signInOnce() {
		const {connection} = deps;
		if (get(connection).step === 'SignedIn') return;
		set('account');
		// kept, so that a reload in the middle of a match goes on with it
		deps.signInChoice?.set('wallet', true);
		const {name, address} = await findWallet();
		const connect = connection.ensureConnected as (
			step: 'SignedIn',
			mechanism: {type: 'wallet'; name: string; address: `0x${string}`},
			options: {requestSignatureRightAway: boolean},
		) => Promise<unknown>;
		await connect(
			'SignedIn',
			{type: 'wallet', name, address},
			{requestSignatureRightAway: true},
		);
	}

	async function prepare() {
		await signIn();
		const account = get(deps.accountExecutor);
		const signer = get(deps.signerExecutor);
		if (account.status !== 'ready' || signer.status !== 'ready')
			throw new GuestError('Your account is not ready. Try again.');

		const {publicClient, delegation} = deps;
		const waiter = {
			waitForTransactionReceipt: ({hash}: {hash: `0x${string}`}) =>
				receiptOf(publicClient, hash),
		};
		const balanceOf = (address: `0x${string}`) =>
			publicClient.getBalance({address});
		const [price, held, signerHeld] = await Promise.all([
			publicClient.getGasPrice(),
			balanceOf(account.address),
			balanceOf(signer.address),
			delegation.update(),
		]);
		const enough = 2n * (price > 0n ? price : 1n) * GAS_PER_ACTION * ACTIONS;

		if (held < enough) {
			set('funding');
			const ask = () =>
				claim({
					publicClient: waiter as typeof publicClient,
					apiBase: faucetApi,
					address: account.address,
					chainId: get(deps.deployments).chain.id,
				});
			try {
				for (let left = 4; ; left--) {
					try {
						await ask();
						break;
					} catch (error) {
						if (!left) throw error;
						console.warn('guest: the faucet is asked again in a moment', error);
						await wait();
					}
				}
			} catch (error) {
				console.error('guest: the faucet gave nothing', error);
				throw new GuestError(
					'Your account could not be made ready. Try again in a moment.',
				);
			}
		}

		if (!isRegistered(get(delegation)) || signerHeld < enough) {
			set('authorising');
			const result = await submitRegistration({
				registry: delegation.registry,
				client: account.client,
				publicClient: waiter,
				account: account.account,
				request: registrationRequest({
					owner: account.address,
					delegate: signer.address,
					value: (await balanceOf(account.address)) / 2n,
				}),
			});
			if (result.status !== 'registered')
				throw new GuestError(
					'This browser could not be made ready to play. Try again.',
				);
		}
		// what is checked before a send reads these stores, not the chain
		await Promise.all([
			delegation.update(),
			deps.accountBalance.update(),
			deps.signerBalance.update(),
		]);
	}

	let running: Promise<void> | undefined;
	let ready = false;

	const check = createBalanceCheckStore({
		publicClient: deps.publicClient,
		gasFee: deps.gasFee,
	});
	// nobody is there to answer "insufficient": it is answered here
	check.subscribe((state) => {
		if (state.step === 'insufficient') queueMicrotask(state.onDismiss);
	});
	const ensureCanAfford = (async (
		...args: Parameters<typeof check.ensureCanAfford>
	) => {
		try {
			return await check.ensureCanAfford(...args);
		} catch (error) {
			if (!(error instanceof InsufficientFundsError)) throw error;
			ready = false;
			throw new GuestError('Your account ran dry. Try again.');
		}
	}) as typeof check.ensureCanAfford;

	return {
		subscribe,
		balanceCheck: {...check, ensureCanAfford},
		async resume() {
			// a kept session is being restored: what it comes to is known after
			await new Promise<void>((resolve) => {
				let stop: (() => void) | undefined;
				let settled = false;
				stop = deps.connection.subscribe((state) => {
					if (settled || ('loading' in state && state.loading)) return;
					settled = true;
					resolve();
					queueMicrotask(() => stop?.());
				});
			});
			if (get(deps.connection).step !== 'Idle') return;
			try {
				await signIn();
			} finally {
				if (!running) set('idle');
			}
		},
		ensure() {
			if (ready && get(deps.connection).step === 'SignedIn')
				return Promise.resolve();
			running ??= prepare()
				.then(() => {
					ready = true;
				})
				.finally(() => {
					running = undefined;
					set('idle');
				});
			return running;
		},
	};
}
