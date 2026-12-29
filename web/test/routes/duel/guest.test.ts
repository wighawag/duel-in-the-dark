import {describe, it, expect, vi} from 'vitest';
import {get, readable, writable} from 'svelte/store';
import {createGuest, type GuestDeps} from '../../../src/routes/duel/lib/guest';

const ACCOUNT = '0x00000000000000000000000000000000000000aa';
const SIGNER = '0x00000000000000000000000000000000000000bb';

/** A browser and a chain, as far as making a guest ready reads and writes them. */
function setup(options: {faucetRefuses?: number} = {}) {
	const balances: Record<string, bigint> = {[ACCOUNT]: 0n, [SIGNER]: 0n};
	const connection = writable<{step: string}>({step: 'Idle'});
	const delegation = writable({step: 'Loaded', allowed: false});
	const writeContract = vi.fn(async ({value}: {value: bigint}) => {
		balances[ACCOUNT] -= value;
		balances[SIGNER] += value;
		delegation.set({step: 'Loaded', allowed: true});
		return '0x01';
	});
	const connect = vi.fn(async () => connection.set({step: 'SignedIn'}));
	const update = async () => undefined;
	const deps = {
		connection: {subscribe: connection.subscribe, ensureConnected: connect},
		accountExecutor: readable({
			status: 'ready',
			address: ACCOUNT,
			account: ACCOUNT,
			client: {writeContract},
		}),
		signerExecutor: readable({status: 'ready', address: SIGNER}),
		accountBalance: {update},
		signerBalance: {update},
		delegation: {
			subscribe: delegation.subscribe,
			update,
			registry: {address: '0x02', abi: [], chainId: 1},
		},
		gasFee: {
			...readable({
				step: 'Loaded',
				fast: {maxFeePerGas: 7n, maxPriorityFeePerGas: 0n},
			}),
			status: readable({loading: false, lastSuccessfulFetch: Date.now()}),
			update,
		},
		deployments: readable({chain: {id: 1}}),
		publicClient: {
			getGasPrice: async () => 7n,
			estimateContractGas: async () => 4_000_000n,
			getBalance: async ({address}: {address: string}) => balances[address],
			getTransactionReceipt: async () => ({status: 'success'}),
		},
	} as unknown as GuestDeps;
	let refusals = options.faucetRefuses ?? 0;
	const claim = vi.fn(async () => {
		if (refusals-- > 0) throw new Error('busy');
		balances[ACCOUNT] += 10n ** 16n;
		return '0x03' as const;
	});
	const guest = createGuest({
		deps,
		faucetApi: 'https://faucet.example',
		findWallet: async () => ({name: 'Burner Wallet', address: ACCOUNT}),
		claim,
		wait: async () => {},
	});
	return {guest, balances, claim, connect, writeContract};
}

describe('a guest', () => {
	it('is signed in, funded and authorised, once', async () => {
		const {guest, balances, claim, connect, writeContract} = setup();
		await Promise.all([guest.ensure(), guest.ensure()]);
		await guest.ensure();
		expect(connect).toHaveBeenCalledTimes(1);
		expect(claim).toHaveBeenCalledTimes(1);
		expect(writeContract).toHaveBeenCalledTimes(1);
		expect(balances[SIGNER]).toBe(5n * 10n ** 15n);
		expect(get(guest)).toBe('idle');
	});

	it('comes back signed in, asking for nothing else', async () => {
		const {guest, claim, connect} = setup();
		await guest.resume();
		await guest.resume();
		expect(connect).toHaveBeenCalledTimes(1);
		expect(claim).not.toHaveBeenCalled();
		expect(get(guest)).toBe('idle');
	});

	it('asks a busy faucet again', async () => {
		const {guest, claim} = setup({faucetRefuses: 4});
		await guest.ensure();
		expect(claim).toHaveBeenCalledTimes(5);
	});

	it('says so when the faucet gives nothing, and can be tried again', async () => {
		const {guest} = setup({faucetRefuses: 5});
		await expect(guest.ensure()).rejects.toThrow(/Try again/);
		await expect(guest.ensure()).resolves.toBeUndefined();
	});

	it('checks a send without a dialog: running dry is an error, and more is got', async () => {
		const {guest, claim, balances} = setup();
		await guest.ensure();
		const check = (value: bigint) =>
			guest.balanceCheck.ensureCanAfford(
				{contract: {value}} as unknown as Parameters<
					typeof guest.balanceCheck.ensureCanAfford
				>[0],
				{
					balance: {
						...readable({step: 'Loaded', value}),
						update: async () => ({step: 'Loaded', value}),
					} as unknown as Parameters<
						typeof guest.balanceCheck.ensureCanAfford
					>[1]['balance'],
					sender: SIGNER,
				},
			);
		await expect(check(0n)).rejects.toThrow(/ran dry/);
		expect(get(guest.balanceCheck).step).toBe('idle');
		balances[ACCOUNT] = 0n;
		balances[SIGNER] = 0n;
		await guest.ensure();
		expect(claim).toHaveBeenCalledTimes(2);
	});
});
