import {get, writable, type Readable} from 'svelte/store';
import type {Context} from '#lib/context/types.js';
import {
	STATUS,
	type DuelStateStore,
	type MatchSummary,
} from '#lib/duel/state.js';
import {getZK, getCircuits} from '#lib/zk/index.js';
import type {
	AnswerChoice,
	Duel,
	DuelSecret,
	DuelState,
	Transition,
} from 'duel-in-the-dark-circuits/duel';
import {createSyncedSecrets} from '#lib/zk-game/synced-secrets.js';
import {createSecretStore, isSecret, type SecretStore} from './secrets';
import {createHistory, type Ending, type HistoryEntry} from './history';
import {NOW_LASTS, type Slot, type Window} from './schedule';
import {receiptOf} from './receipt';
import {seatOf, type PickMode} from './view';
import {
	currentPlayer,
	sendAsSigner as sendAsSignerTo,
	sendFromAccount as sendFromAccountTo,
	type SendDeps,
	type SendResult,
	type WriteRequest,
} from '#lib/zk-game/send.js';

/**
 * duel-in-the-dark's client: what the /duel page shows and does.
 *
 * Reads are the app context's `onchainState` (see #lib/duel). Every action
 * proves what it has to (in the browser) against the state the chain holds
 * RIGHT NOW (read fresh, not from the polled view, so a proof is never made
 * for a state that already moved on), stores any new secret BEFORE sending
 * (see #lib/zk-game/secrets.js), sends through the right executor (see
 * #lib/zk-game/send.js) and refreshes. The page renders this and wires clicks.
 */

export type {MatchStatus, MatchSummary, GameView} from '#lib/duel/state.js';

export type Activity =
	| {step: 'idle'}
	| {
			step: 'preparing' | 'proving' | 'sending' | 'confirming';
			action: string;
	  }
	| {step: 'done'; action: string; result: SendResult}
	| {step: 'failed'; action: string; message: string};

export type DuelGame = {
	/** the app context's onchainState: the game's matches, polled */
	view: DuelStateStore;
	activity: Readable<Activity>;
	/** the watched match's history, from its `Acted` events */
	history: Readable<HistoryEntry[]>;
	/** how the watched match ended, once it has (its `MatchFinished` event) */
	ending: Readable<Ending | undefined>;
	/** which match `history` follows, and `view` keeps (undefined: none) */
	watch(matchId: bigint | undefined): void;
	/** The player's own hidden room in `match`, read from this browser's secrets. */
	myRoom(match: MatchSummary, player: string | undefined): number | undefined;
	/** The player's whole hidden state in `match` (room, traps, charge). */
	mySecret(
		match: MatchSummary,
		player: string | undefined,
	): DuelSecret | undefined;
	/**
	 * Keeps what the player's other devices need where they can read it, and
	 * asks for what this one lacks: called with the matches as they are read.
	 */
	shareSecrets(
		matches: readonly MatchSummary[],
		player: string | undefined,
	): void;
	/** resolves to the new match, once it is on the chain */
	create(room: number, stake: bigint): Promise<bigint | undefined>;
	/** opens a match for one of these times; resolves to it, as `create` does */
	offer(
		windows: readonly Window[],
		notice: number,
		stake: bigint,
	): Promise<bigint | undefined>;
	accept(match: MatchSummary, slot: Slot): Promise<void>;
	/** hides in `room`, in a match whose time is agreed */
	takePlace(match: MatchSummary, room: number): Promise<void>;
	join(match: MatchSummary, room: number): Promise<void>;
	/** a move during play, or the free move after a shot */
	move(match: MatchSummary, to: number): Promise<void>;
	dropDown(match: MatchSummary): Promise<void>;
	shoot(match: MatchSummary, target: number): Promise<void>;
	listen(match: MatchSummary): Promise<void>;
	/** a trap here; with two set, `replace` is the room of the one it replaces */
	setTrap(match: MatchSummary, replace?: number): Promise<void>;
	detonate(match: MatchSummary, room: number): Promise<void>;
	remoteCharge(match: MatchSummary, room: number): Promise<void>;
	fireCharge(match: MatchSummary): Promise<void>;
	coolantPurge(match: MatchSummary): Promise<void>;
	maintenanceChute(match: MatchSummary): Promise<void>;
	stimRations(match: MatchSummary): Promise<void>;
	motionTracker(match: MatchSummary): Promise<void>;
	/** answer the pending query; `choice` is what the rules leave to the player */
	answer(match: MatchSummary, choice?: AnswerChoice): Promise<void>;
	/** what clicking `room` does in pick mode `mode` (not 'start': no match yet) */
	pick(match: MatchSummary, mode: PickMode, room: number): Promise<void>;
	endTurn(match: MatchSummary): Promise<void>;
	claimTimeout(match: MatchSummary): Promise<void>;
	cancel(match: MatchSummary): Promise<void>;
	withdraw(): Promise<void>;
	exportSecrets(): Promise<string>;
	importSecrets(json: string): Promise<number>;
};

/** What nodes say of a transaction whose place another one of the same key took. */
const TAKEN_NONCE = /underpriced|nonce too low|already known|nonce.*used/i;

export function createDuelGame(
	context: SendDeps &
		Pick<
			Context,
			'publicClient' | 'deployments' | 'onchainState' | 'accountData'
		>,
	options: {
		/** where secrets are kept; the browser's localStorage unless a test says otherwise */
		storage?: Pick<Storage, 'getItem' | 'setItem'>;
		/** what comes before any action: a guest is made ready (see ./guest) */
		prepare?: () => Promise<void>;
	} = {},
): DuelGame {
	const contract = () => context.deployments.get().contracts.Duel;
	type GameAbi = ReturnType<typeof contract>['abi'];
	const sendFromAccount = (
		build: (player: `0x${string}`) => WriteRequest<GameAbi>,
	) => sendFromAccountTo<GameAbi>(context, build);
	const sendAsSigner = (
		action: string,
		build: (player: `0x${string}`) => WriteRequest<GameAbi>,
	) => sendAsSignerTo<GameAbi>(context, action, build);

	const view = context.onchainState;
	const activity = writable<Activity>({step: 'idle'});

	let duel: Promise<Duel> | undefined;
	function prover(): Promise<Duel> {
		duel ??= Promise.all([
			getZK(),
			getCircuits(),
			import('duel-in-the-dark-circuits/duel'),
		]).then(([zk, circuits, {createDuel}]) => createDuel(zk, circuits));
		return duel;
	}

	const synced = createSyncedSecrets({
		accountData: context.accountData,
		isSecret,
	});

	/** This browser's store first, and what the other devices share beside it. */
	function secretsFor(player: string): SecretStore {
		const {chain} = context.deployments.get();
		const local = createSecretStore(
			{chainId: chain.id, contract: contract().address, player},
			options.storage ?? localStorage,
		);
		return {
			...local,
			put(secret) {
				local.put(secret);
				synced.put(player, secret);
			},
			get: (commitment) =>
				local.get(commitment) ?? synced.get(player, commitment),
		};
	}

	function mySecret(
		match: MatchSummary,
		player: string | undefined,
	): DuelSecret | undefined {
		if (!player) return undefined;
		const seat = seatOf(match, player);
		return seat === undefined
			? undefined
			: secretsFor(player).get(match.seats[seat].commitment);
	}

	async function freshState(match: MatchSummary): Promise<DuelState> {
		const s = await context.publicClient.readContract({
			...contract(),
			functionName: 'getState',
			args: [match.id],
		});
		return {
			...s,
			commitments: [s.commitments[0], s.commitments[1]],
			hits: [s.hits[0], s.hits[1]],
		};
	}

	async function requireSecret(state: DuelState, seat: number, player: string) {
		const find = () => secretsFor(player).get(state.commitments[seat]);
		if (!find()) await synced.fetch();
		const secret = find();
		if (!secret) {
			throw new Error(
				'This browser does not know your room in this match. Open the match where you played last.',
			);
		}
		return secret;
	}

	function requireSeat(match: MatchSummary, player: string) {
		const seat = seatOf(match, player);
		if (seat === undefined) throw new Error('You are not in this match.');
		return seat;
	}

	/** Whether anything an action can change in `match` is no longer as shown. */
	async function changed(match: MatchSummary): Promise<boolean> {
		const [board, {state, seats}] = await Promise.all([
			freshState(match),
			context.publicClient.readContract({
				...contract(),
				functionName: 'getMatch',
				args: [match.id],
			}),
		]);
		const position = (m: Pick<MatchSummary, 'status' | 'seats' | 'board'>) => [
			m.status,
			...m.seats.map((s) => [s.player, s.commitment]),
			...Object.entries(m.board).sort(),
		];
		const status = STATUS[state.status] ?? 'None';
		return position({status, seats, board}).join() !== position(match).join();
	}

	/**
	 * Waits for `hash` to be in a block and for the view to show it, so that the
	 * page never offers an action on a board that has already changed. False
	 * when that took too long: it is still on its way.
	 */
	async function confirmed(
		hash: `0x${string}`,
		overtaken: () => Promise<boolean>,
	): Promise<boolean> {
		let receipt;
		try {
			receipt = await receiptOf(context.publicClient, hash, {overtaken});
		} catch {
			return false;
		}
		if (receipt.status === 'reverted')
			throw new Error('The game refused it. Look at the match and try again.');
		await view.update();
		return true;
	}

	/**
	 * Run one action: prove (optional), send, wait for it, report.
	 *
	 * In a `match`, one that comes to nothing because the match moved on is no
	 * failure: the same player has it open on another device, which did this
	 * first (both give the answers that leave no choice). The board says the rest.
	 */
	async function run(
		action: string,
		steps: (player: `0x${string}`) => Promise<SendResult>,
		match?: MatchSummary,
	) {
		const overtaken = async () => !!match && (await changed(match));
		const movedOn = async (why: string) => {
			// both devices sign with the same key: the node turns the second away
			// while the first is not in a block yet
			let tries = TAKEN_NONCE.test(why) ? 8 : 1;
			for (;;) {
				if (await overtaken().catch(() => false)) return true;
				if (--tries === 0) return false;
				await new Promise((resolve) => setTimeout(resolve, 700));
			}
		};
		try {
			if (options.prepare) {
				activity.set({step: 'preparing', action});
				await options.prepare();
			}
			activity.set({step: 'proving', action});
			const player = await currentPlayer(context);
			if (!player) {
				activity.set({step: 'idle'});
				return;
			}
			const result = await steps(player);
			if (result.status === 'submitted') {
				activity.set({step: 'confirming', action});
				if (await confirmed(result.hash, overtaken)) {
					activity.set({step: 'idle'});
					return;
				}
			}
			activity.set(
				result.status === 'error' &&
					(await movedOn(`${result.message} ${result.details}`))
					? {step: 'idle'}
					: {step: 'done', action, result},
			);
		} catch (error) {
			activity.set(
				(await movedOn(String(error)))
					? {step: 'idle'}
					: {
							step: 'failed',
							action,
							message: error instanceof Error ? error.message : String(error),
						},
			);
		}
		void view.update();
	}

	const sending = (action: string) => activity.set({step: 'sending', action});

	/**
	 * One proven transition: read the state the chain holds now, prove with
	 * this player's secret (`prove` gets it), keep any new secret BEFORE
	 * sending, and send it to `act`.
	 */
	function transition(
		action: string,
		match: MatchSummary,
		prove: (
			duel: Duel,
			state: DuelState,
			secret: DuelSecret,
		) => Promise<Transition & {secret?: DuelSecret}>,
	) {
		return run(
			action,
			async (player) => {
				const state = await freshState(match);
				const seat = requireSeat(match, player);
				const t = await prove(
					await prover(),
					state,
					await requireSecret(state, seat, player),
				);
				if (t.secret) secretsFor(player).put(t.secret);
				sending(action);
				return sendAsSigner(action, (p) => ({
					...contract(),
					functionName: 'act',
					args: [match.id, p, t.circuit, t.next, t.proof.proof],
				}));
			},
			match,
		);
	}

	const history = createHistory({
		publicClient: context.publicClient,
		contract,
	});

	const api: DuelGame = {
		view,
		activity,
		history,
		ending: history.ending,
		watch(matchId) {
			history.watch(matchId);
			view.follow(matchId);
		},
		myRoom(match, player) {
			return mySecret(match, player)?.room;
		},
		mySecret,

		shareSecrets(matches, player) {
			if (!player) return;
			const {chain} = context.deployments.get();
			const local = createSecretStore(
				{chainId: chain.id, contract: contract().address, player},
				options.storage ?? localStorage,
			);
			for (const match of matches) {
				const seat = seatOf(match, player);
				if (
					seat === undefined ||
					match.status === 'Finished' ||
					match.status === 'Cancelled'
				)
					continue;
				const {commitment} = match.seats[seat];
				// not hidden yet
				if (/^0x0+$/.test(commitment)) continue;
				const secret = local.get(commitment);
				if (secret) synced.put(player, secret);
				else if (!synced.get(player, commitment)) void synced.fetch();
			}
		},

		async create(room, stake) {
			let mine: string | undefined;
			await run('Create a match', async (player) => {
				const {secret, proof} = await (await prover()).start(room);
				secretsFor(player).put(secret);
				mine = secret.commitment;
				sending('Create a match');
				return sendFromAccount((p) => ({
					...contract(),
					functionName: 'openMatch',
					args: [
						p,
						secret.commitment,
						proof.proof,
						BigInt(Math.floor(Date.now() / 1000) + NOW_LASTS),
					],
					value: stake,
				}));
			});
			const $view = get(view);
			return $view.step === 'Loaded'
				? $view.matches.find((m) => m.seats[0]?.commitment === mine)?.id
				: undefined;
		},

		async offer(windows, notice, stake) {
			let creator: string | undefined;
			await run('Offer times', async (player) => {
				creator = player;
				sending('Offer times');
				return sendFromAccount((p) => ({
					...contract(),
					functionName: 'offerMatch',
					args: [p, windows.map((w) => ({...w, from: BigInt(w.from)})), notice],
					value: stake,
				}));
			});
			const $view = get(view);
			// the latest first: the one just made
			return $view.step === 'Loaded' && get(activity).step === 'idle'
				? $view.matches.find(
						(m) => m.status === 'Open' && seatOf(m, creator) === 0,
					)?.id
				: undefined;
		},

		accept(match, slot) {
			return run('Accept the time', async () => {
				sending('Accept the time');
				return sendFromAccount((p) => ({
					...contract(),
					functionName: 'acceptMatch',
					args: [match.id, p, BigInt(slot.window), BigInt(slot.at)],
					value: match.stake,
				}));
			});
		},

		takePlace(match, room) {
			return run(
				'Hide',
				async (player) => {
					const {secret, proof} = await (await prover()).start(room);
					secretsFor(player).put(secret);
					sending('Hide');
					return sendAsSigner('Hide', (p) => ({
						...contract(),
						functionName: 'takePlace',
						args: [match.id, p, secret.commitment, proof.proof],
					}));
				},
				match,
			);
		},

		join(match, room) {
			return run('Join the match', async (player) => {
				const {secret, proof} = await (await prover()).start(room);
				secretsFor(player).put(secret);
				sending('Join the match');
				return sendFromAccount((p) => ({
					...contract(),
					functionName: 'joinMatch',
					args: [match.id, p, secret.commitment, proof.proof],
					value: match.stake,
				}));
			});
		},

		move: (match, to) =>
			transition('Move', match, (d, s, x) => d.move(s, x, to)),
		dropDown: (match) =>
			transition('Drop Down', match, (d, s, x) => d.dropDown(s, x)),
		shoot: (match, target) =>
			transition('Shoot', match, (d, s, x) => d.shoot(s, x, target)),
		listen: (match) => transition('Listen', match, (d, s) => d.listen(s)),
		setTrap: (match, replace) =>
			transition('Set a trap', match, (d, s, x) => d.setTrap(s, x, replace)),
		detonate: (match, room) =>
			transition('Detonate', match, (d, s, x) => d.detonate(s, x, room)),
		remoteCharge: (match, room) =>
			transition('Remote Charge', match, (d, s, x) =>
				d.remoteCharge(s, x, room),
			),
		fireCharge: (match) =>
			transition('Set off the Remote Charge', match, (d, s, x) =>
				d.fireCharge(s, x),
			),
		coolantPurge: (match) =>
			transition('Coolant Purge', match, (d, s, x) => d.coolantPurge(s, x)),
		maintenanceChute: (match) =>
			transition('Maintenance Chute', match, (d, s, x) =>
				d.maintenanceChute(s, x),
			),
		stimRations: (match) =>
			transition('Stim Rations', match, (d, s, x) => d.stimRations(s, x)),
		motionTracker: (match) =>
			transition('Motion Tracker', match, (d, s, x) => d.motionTracker(s, x)),
		answer: (match, choice) =>
			transition('Answer', match, (d, s, x) => d.answer(s, x, choice)),

		pick(match, mode, room) {
			switch (mode) {
				case 'move':
					return api.move(match, room);
				case 'shoot':
					return api.shoot(match, room);
				case 'detonate':
					return api.detonate(match, room);
				case 'charge':
					return api.remoteCharge(match, room);
				case 'replace':
					return api.setTrap(match, room);
				case 'reveal':
					return api.answer(match, {reveal: room});
				case 'flee':
					return api.answer(match, {to: room});
				default:
					return Promise.resolve();
			}
		},

		endTurn(match) {
			return run(
				'End the turn',
				async () => {
					sending('End the turn');
					return sendAsSigner('End the turn', (p) => ({
						...contract(),
						functionName: 'endTurn',
						args: [match.id, p],
					}));
				},
				match,
			);
		},

		claimTimeout(match) {
			return run(
				'End the match',
				async () => {
					sending('End the match');
					return sendAsSigner('End the match', () => ({
						...contract(),
						functionName: 'claimTimeout',
						args: [match.id],
						// about 80,000; not estimated (see WriteRequest)
						gas: 300_000n,
					}));
				},
				match,
			);
		},

		cancel(match) {
			return run(
				'Cancel the match',
				async () => {
					sending('Cancel the match');
					return sendFromAccount((p) => ({
						...contract(),
						functionName: 'cancelMatch',
						args: [match.id, p],
					}));
				},
				match,
			);
		},

		withdraw() {
			return run('Withdraw', async () => {
				sending('Withdraw');
				return sendFromAccount(() => ({
					...contract(),
					functionName: 'withdraw',
				}));
			});
		},

		async exportSecrets() {
			const player = await currentPlayer(context);
			return player ? secretsFor(player).exportAll() : '{}';
		},

		async importSecrets(json) {
			const player = await currentPlayer(context);
			return player ? secretsFor(player).importAll(json) : 0;
		},
	};
	return api;
}
