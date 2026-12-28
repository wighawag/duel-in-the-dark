import {describe, it, expect} from 'vitest';
import {readable} from 'svelte/store';
import type {PublicClient} from 'viem';
import {createDuelState} from '#lib/duel/state.js';

const ME = '0x00000000000000000000000000000000000000aa';

/** A chain with `last` matches, all open, of which `mine` have me in them. */
function chain(last: number, mine: number[]) {
	const read: Record<string, (id: bigint) => unknown> = {
		lastMatchId: () => BigInt(last),
		maxTurns: () => 30,
		turnDuration: () => 600n,
		balanceOf: () => 0n,
		getMatch: () => ({state: {status: 1, deadline: 0n}, seats: []}),
		getState: () => ({commitments: [], hits: []}),
		getSchedule: () => ({startsAt: 0n, joinBefore: 0n, windows: []}),
	};
	const deployments = {contracts: {Duel: {address: ME, abi: []}}};
	return createDuelState({
		publicClient: {
			readContract: async (q: {functionName: string; args?: [bigint]}) =>
				read[q.functionName](q.args?.[0] ?? 0n),
			getContractEvents: async () =>
				mine.map((id) => ({args: {matchId: BigInt(id)}})),
		} as unknown as PublicClient,
		deployments: {
			...readable(deployments),
			get: () => deployments,
		} as unknown as Parameters<typeof createDuelState>[0]['deployments'],
		account: readable(ME),
	});
}

describe('the matches read', () => {
	const ids = async (store: ReturnType<typeof chain>) => {
		const v = await store.update();
		return v.step === 'Loaded' ? v.matches.map((m) => Number(m.id)) : [];
	};

	it("keeps the player's own and the followed one, however old", async () => {
		const store = chain(100, [3, 95]);
		const stop = store.subscribe(() => {});
		const recent = Array.from({length: 20}, (_, i) => 100 - i);
		expect(await ids(store)).toEqual([...recent, 3]);
		store.follow(40n);
		expect(await ids(store)).toEqual([...recent, 40, 3]);
		// one that does not exist is not asked for
		store.follow(500n);
		expect(await ids(store)).toEqual([...recent, 3]);
		stop();
	});
});
