import {derived, readable, type Readable} from 'svelte/store';
import type {PublicClient} from 'viem';
import type {TypedDeployments} from '#lib/deployments-store.js';
import type {Account} from '#lib/core/connection/types.js';
import {
	createPollingStore,
	type PollingStore,
} from '#lib/core/connection/polling-store.js';

/**
 * The game's onchain state: what the app context calls `onchainState`, the one
 * member core consumes (it refreshes it when a transaction of ours lands, and
 * reads its status for the RPC-health banner).
 *
 * For the reference game that is the latest matches, plus the connected
 * player's withdrawable balance. Polled; refetched at once when the account
 * changes. A game whose state is better built from events supplies its own
 * store with the same shape instead.
 */

export const STATUS = [
	'None',
	'Open',
	'Active',
	'Finished',
	'Cancelled',
] as const;
export type MatchStatus = (typeof STATUS)[number];

/** How many of the latest matches are read. */
const RECENT = 20;

export type MatchSummary = {
	id: bigint;
	status: MatchStatus;
	turnSeat: number;
	actionPoints: number;
	awaiting: number;
	winner: number;
	deadline: number;
	stake: bigint;
	seats: readonly {player: `0x${string}`; commitment: `0x${string}`}[];
	pendingGuess: number;
};

export type GameView = {
	player?: `0x${string}`;
	balance: bigint;
	matches: MatchSummary[];
};

export type GameStateStore = PollingStore<GameView>;

export function createGameState(params: {
	publicClient: PublicClient;
	deployments: Readable<TypedDeployments> & {get(): TypedDeployments};
	account: Readable<Account>;
	/** When present, nothing is read while it is false (no RPC of our own yet). */
	fetchGate?: Readable<boolean>;
	fetchInterval?: number;
}): GameStateStore {
	const {publicClient, deployments} = params;
	const source = derived(
		[params.fetchGate ?? readable(true), params.account],
		([$gate, $account]) => ($gate ? {account: $account} : undefined),
	);

	return createPollingStore<GameView, {account: Account} | undefined>(
		async (current) => {
			const c = deployments.get().contracts.HideAndSeek;
			const player = current?.account;
			const last = await publicClient.readContract({
				...c,
				functionName: 'lastMatchId',
			});
			const ids: bigint[] = [];
			for (let id = last; id > 0n && ids.length < RECENT; id--) ids.push(id);
			const matches = await Promise.all(
				ids.map(async (id) => {
					const [m, pendingGuess] = await Promise.all([
						publicClient.readContract({
							...c,
							functionName: 'getMatch',
							args: [id],
						}),
						publicClient.readContract({
							...c,
							functionName: 'pendingGuess',
							args: [id],
						}),
					]);
					return {
						id,
						status: STATUS[m.state.status] ?? 'None',
						turnSeat: m.state.turnSeat,
						actionPoints: m.state.actionPoints,
						awaiting: m.state.awaiting,
						winner: m.state.winner,
						deadline: Number(m.state.deadline),
						stake: m.state.stake,
						seats: m.seats,
						pendingGuess,
					} satisfies MatchSummary;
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
			fetchInterval: params.fetchInterval ?? 3_000,
			source: {
				store: source,
				key: (v) => (v ? `on:${v.account ?? ''}` : undefined),
			},
		},
	);
}
