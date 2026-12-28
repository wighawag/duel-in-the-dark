import {derived, get, readable, type Readable} from 'svelte/store';
import type {PublicClient} from 'viem';
import type {TypedDeployments} from '#lib/deployments-store.js';
import type {Account} from '#lib/core/connection/types.js';
import {
	createPollingStore,
	type PollingStore,
} from '#lib/core/connection/polling-store.js';

/**
 * The game's onchain state, the app context's `onchainState`: the latest
 * matches, each with the public duel `State` the circuits see (`getState`),
 * plus the connected player's withdrawable balance. Polled; refetched at once
 * when the account changes.
 */

export const STATUS = [
	'None',
	'Open',
	'Active',
	'Finished',
	'Cancelled',
	'Agreed',
] as const;
export type MatchStatus = (typeof STATUS)[number];

/**
 * How many of the latest matches are read. The connected player's own (as many
 * of them) and the one being looked at (`follow`) are read however old: a time
 * agreed days ahead must not go out of sight because others play.
 */
const RECENT = 20;

/** The public duel state, as the circuits and `Duel.getState` have it. */
export type BoardState = {
	commitments: readonly [`0x${string}`, `0x${string}`];
	hits: readonly [number, number];
	actor: number;
	ap: number;
	phase: number;
	argA: number;
	argB: number;
	sealedRoom: number;
	turn: number;
	acted: number;
	sealedTurn: number;
	tracked: number;
	armed: number;
	last: number;
};

export type MatchSummary = {
	id: bigint;
	status: MatchStatus;
	turnSeat: number;
	actionPoints: number;
	awaiting: number;
	winner: number;
	deadline: number;
	stake: bigint;
	/** the deployment's turn limit (0: none); the same for every match */
	maxTurns: number;
	/** how long a player has to act, and to take their place after the agreed time */
	turnDuration: number;
	/** when it may start (ScheduledMatches), in seconds; 0 for what is not set */
	schedule: {
		startsAt: number;
		joinBefore: number;
		notice: number;
		windows: {from: number; length: number; count: number}[];
	};
	seats: readonly {player: `0x${string}`; commitment: `0x${string}`}[];
	board: BoardState;
};

export type GameView = {
	player?: `0x${string}`;
	balance: bigint;
	matches: MatchSummary[];
};

export type DuelStateStore = PollingStore<GameView> & {
	/** Reads this match too, whatever its age, until another is followed. */
	follow(matchId: bigint | undefined): void;
};

export function createDuelState(params: {
	publicClient: PublicClient;
	deployments: Readable<TypedDeployments> & {get(): TypedDeployments};
	account: Readable<Account>;
	/** When present, nothing is read while it is false (no RPC of our own yet). */
	fetchGate?: Readable<boolean>;
	fetchInterval?: number;
}): DuelStateStore {
	const {publicClient, deployments} = params;
	const source = derived(
		[params.fetchGate ?? readable(true), params.account],
		([$gate, $account]) => ($gate ? {account: $account} : undefined),
	);

	// a match that is over never changes: read once, so that polling often costs
	// little however many there have been
	const over = new Map<string, MatchSummary>();

	let followed: bigint | undefined;

	/** The matches a player has a seat in, asked once: later ones are recent. */
	const own = new Map<string, Promise<bigint[]>>();
	function matchesOf(player: `0x${string}`): Promise<bigint[]> {
		const c = deployments.get().contracts.Duel;
		const key = `${c.address}:${player}`;
		let found = own.get(key);
		if (!found) {
			found = publicClient
				.getContractEvents({
					address: c.address,
					abi: c.abi,
					eventName: 'MatchJoined',
					args: {player},
					fromBlock: BigInt((c as {startBlock?: number}).startBlock ?? 0),
				})
				.then((logs) =>
					logs
						.map((l) => l.args.matchId)
						.filter((id) => id !== undefined)
						.slice(-RECENT),
				);
			own.set(key, found);
			// a failure is that fetch's, and the next one asks again
			found.catch(() => own.delete(key));
		}
		return found;
	}

	const store = createPollingStore<GameView, {account: Account} | undefined>(
		async (current) => {
			const c = deployments.get().contracts.Duel;
			const player = current?.account;
			const [mine, last, maxTurns, turnDuration] = await Promise.all([
				player ? matchesOf(player) : [],
				publicClient.readContract({...c, functionName: 'lastMatchId'}),
				publicClient.readContract({...c, functionName: 'maxTurns'}),
				publicClient.readContract({...c, functionName: 'turnDuration'}),
			]);
			const wanted = new Set(mine);
			for (let id = last; id > 0n && id > last - BigInt(RECENT); id--)
				wanted.add(id);
			if (followed !== undefined && followed <= last) wanted.add(followed);
			// the latest first
			const ids = [...wanted].sort((a, b) => (a < b ? 1 : -1));
			const matches = await Promise.all(
				ids.map(async (id) => {
					const known = over.get(`${c.address}:${id}`);
					if (known) return known;
					const [m, s, when] = await Promise.all([
						publicClient.readContract({
							...c,
							functionName: 'getMatch',
							args: [id],
						}),
						publicClient.readContract({
							...c,
							functionName: 'getState',
							args: [id],
						}),
						publicClient.readContract({
							...c,
							functionName: 'getSchedule',
							args: [id],
						}),
					]);
					const summary = {
						id,
						status: STATUS[m.state.status] ?? 'None',
						turnSeat: m.state.turnSeat,
						actionPoints: m.state.actionPoints,
						awaiting: m.state.awaiting,
						winner: m.state.winner,
						deadline: Number(m.state.deadline),
						stake: m.state.stake,
						maxTurns,
						turnDuration: Number(turnDuration),
						schedule: {
							startsAt: Number(when.startsAt),
							joinBefore: Number(when.joinBefore),
							notice: when.notice,
							windows: when.windows.map((w) => ({
								from: Number(w.from),
								length: w.length,
								count: w.count,
							})),
						},
						seats: m.seats,
						board: {
							...s,
							commitments: [s.commitments[0], s.commitments[1]],
							hits: [s.hits[0], s.hits[1]],
						},
					} satisfies MatchSummary;
					if (summary.status === 'Finished' || summary.status === 'Cancelled')
						over.set(`${c.address}:${id}`, summary);
					return summary;
				}),
			);
			const balance = player
				? await publicClient.readContract({
						...c,
						functionName: 'balanceOf',
						args: [player],
					})
				: 0n;
			return {player, balance, matches};
		},
		{
			fetchInterval: params.fetchInterval ?? 1_500,
			source: {
				store: source,
				key: (v) => (v ? `on:${v.account ?? ''}` : undefined),
			},
		},
	);
	return {
		...store,
		follow(matchId) {
			if (matchId === followed) return;
			followed = matchId;
			const $view = get(store);
			if (
				matchId !== undefined &&
				$view.step === 'Loaded' &&
				!$view.matches.some((m) => m.id === matchId)
			)
				void store.update();
		},
	};
}
