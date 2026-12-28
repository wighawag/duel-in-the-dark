import {describe, it, expect} from 'vitest';
import {
	ACTION,
	MOVES,
	PHASE,
	ROOMS,
	type Hidden,
} from 'duel-in-the-dark-circuits/duel';
import type {MatchSummary} from '#lib/duel/state.js';
import {roomActions} from '../../../src/routes/duel/lib/actions';
import {forcedStep, latestNews} from '../../../src/routes/duel/lib/news';
import {historyOf, type ActedEvent} from '../../../src/routes/duel/lib/history';
import {CORRIDORS} from '../../../src/routes/duel/lib/ship';
import {actionsFor, roleIn} from '../../../src/routes/duel/lib/view';

const A = '0x00000000000000000000000000000000000000aa';
const B = '0x00000000000000000000000000000000000000bb';

function match(board: Partial<MatchSummary['board']> = {}): MatchSummary {
	return {
		id: 1n,
		status: 'Active',
		turnSeat: 0,
		actionPoints: 2,
		awaiting: 0,
		winner: 0,
		deadline: 1000,
		stake: 0n,
		maxTurns: 30,
		turnDuration: 600,
		schedule: {startsAt: 0, joinBefore: 0, notice: 0, windows: []},
		seats: [
			{player: A, commitment: '0x01'},
			{player: B, commitment: '0x02'},
		],
		board: {
			commitments: ['0x01', '0x02'],
			hits: [0, 0],
			actor: 0,
			ap: 2,
			phase: PHASE.PLAY,
			argA: 0,
			argB: 0,
			sealedRoom: 0,
			turn: 1,
			acted: 0,
			sealedTurn: 0,
			tracked: 0,
			armed: 0,
			last: 0,
			...board,
		},
	};
}
const at = (room: number, traps: [number, number] = [0, 0]): Hidden => ({
	room,
	traps,
	charge: 0,
});

describe('the plan of the ship', () => {
	it('draws exactly the passages of the rules', () => {
		const drawn = CORRIDORS.map((c) => [...c.rooms].sort().join());
		const rules = ROOMS.flatMap((a) =>
			MOVES[a].filter((b) => a < b).map((b) => `${a},${b}`),
		);
		expect(drawn.sort()).toEqual(rules.sort());
	});
});

describe('what a room offers', () => {
	const offers = (me: Hidden, room: number, m = match()) =>
		roomActions({match: m, can: actionsFor(m, roleIn(m, A, 0), me), me, room})
			.filter((a) => a.enabled)
			.map((a) => a.id);

	it('keeps what is done where one stands in that room', () => {
		expect(offers(at(1), 1)).toEqual([
			'listen',
			'setTrap',
			'coolantPurge',
			'shoot',
		]);
		expect(offers(at(1, [1, 0]), 1)).toEqual([
			'listen',
			'coolantPurge',
			'shoot',
			'detonate',
		]);
	});

	it('offers a move, a shot or a trap where the rules do', () => {
		expect(offers(at(1), 2)).toEqual(['move', 'shoot']);
		expect(offers(at(1), 5)).toEqual(['move']);
		expect(offers(at(1), 4)).toEqual(['shoot']);
		expect(offers(at(1), 8)).toEqual([]);
		expect(offers(at(1, [8, 0]), 8)).toEqual(['detonate']);
		expect(offers(at(8), 1)).toEqual(['remoteCharge']);
		expect(offers(at(1), 2, match({ap: 1}))).toEqual(['move']);
	});
});

describe('the news', () => {
	const ev = (
		seat: number,
		last: number,
		phase: number,
		argA = 0,
		argB = 0,
		hits: [number, number] = [0, 0],
	): ActedEvent => ({seat, last, phase, argA, argB, hits});

	it('says a hit from each side, and keeps a listen until something newer', () => {
		const shot = historyOf([
			ev(0, ACTION.SHOOT, PHASE.SHOT, 4, 7),
			ev(1, ACTION.ANSWER, PHASE.MOVE_AFTER_SHOT, 4, 7, [0, 1]),
			ev(0, ACTION.FORCED_MOVE, PHASE.PLAY, 0, 0, [0, 1]),
		]);
		expect(latestNews(shot, 0)).toEqual({tone: 'good', text: 'Hit!'});
		expect(latestNews(shot.slice(0, 2), 1)).toEqual({
			tone: 'bad',
			text: 'You are hit!',
		});
		const heard = historyOf([
			ev(0, ACTION.LISTEN, PHASE.LISTEN),
			ev(1, ACTION.ANSWER, PHASE.PLAY, 0, 2),
			ev(0, ACTION.MOVE, PHASE.PLAY),
		]);
		expect(latestNews(heard, 0)?.text).toBe('They are next to the Bridge');
		expect(latestNews([], 0)).toBeUndefined();
	});
});

describe('a step without a choice', () => {
	it('is an answer that is only the truth, or a charge that is due', () => {
		const shot = match({phase: PHASE.SHOT, argA: 4, argB: 7});
		expect(forcedStep(shot, roleIn(shot, B, 0), at(7))?.kind).toBe('answer');
		expect(forcedStep(shot, roleIn(shot, A, 0), at(4))).toBeUndefined();
		const listen = match({phase: PHASE.LISTEN});
		expect(forcedStep(listen, roleIn(listen, B, 0), at(7))).toBeUndefined();
		const due = match({armed: 1, turn: 3, acted: 1});
		expect(forcedStep(due, roleIn(due, A, 0), at(1))?.kind).toBe('fireCharge');
	});

	it('is not offered without the secret, and differs from one time to the next', () => {
		const one = match({phase: PHASE.SHOT, argA: 4, argB: 7, turn: 1});
		const two = match({phase: PHASE.SHOT, argA: 4, argB: 7, turn: 3});
		expect(forcedStep(one, roleIn(one, B, 0), undefined)).toBeUndefined();
		expect(forcedStep(one, roleIn(one, B, 0), at(7))?.key).not.toBe(
			forcedStep(two, roleIn(two, B, 0), at(7))?.key,
		);
	});
});
