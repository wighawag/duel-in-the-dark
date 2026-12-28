import {
	ACTION,
	PHASE,
	ROOM_NAMES,
	type Hidden,
	type Room,
} from 'duel-in-the-dark-circuits/duel';
import type {MatchSummary} from '#lib/duel/state.js';
import {pickModeFor, roleIn, type MatchRole} from './view';
import {describe, type HistoryEntry} from './history';

export type News = {tone: 'good' | 'bad' | 'plain'; text: string};

const the = (room: number) => `the ${ROOM_NAMES[room as Room]}`;

/**
 * The last thing worth knowing, in a few words: what the other player did, or
 * what came of this one's own action. Own actions say nothing by themselves (the
 * ship shows them), so the answer to a listen stays until something newer.
 */
export function latestNews(
	history: readonly HistoryEntry[],
	mySeat: number | undefined,
): News | undefined {
	for (let i = history.length - 1; i >= 0; i--) {
		const e = history[i];
		const mine = e.seat === mySeat;
		if (e.last !== ACTION.ANSWER) {
			if (mine) continue;
			return {tone: 'plain', text: describe(e, mySeat)};
		}
		if (e.hitSeat !== undefined)
			return e.hitSeat === mySeat
				? {tone: 'bad', text: 'You are hit!'}
				: {tone: 'good', text: 'Hit!'};
		switch (e.asked) {
			case PHASE.LISTEN:
			case PHASE.TRACKER:
				if (e.asked === PHASE.TRACKER && e.argA === 1)
					return mine
						? {tone: 'bad', text: `They found you in ${the(e.argB)}`}
						: {tone: 'good', text: `They are in ${the(e.argB)}!`};
				return mine
					? {tone: 'plain', text: `They heard you near ${the(e.argB)}`}
					: {tone: 'good', text: `They are next to ${the(e.argB)}`};
			case PHASE.SHOT:
			case PHASE.DETONATION:
			case PHASE.CHARGE:
				return mine
					? {tone: 'plain', text: `They missed: ${ROOM_NAMES[e.argB as Room]}`}
					: {tone: 'plain', text: 'Miss'};
			default:
				return {tone: 'plain', text: describe(e, mySeat)};
		}
	}
	return undefined;
}

/**
 * The step the rules leave no choice about, if one is due: an answer that is
 * only the truth, or this player's own charge going off. `key` tells one such
 * step from the next.
 */
export function forcedStep(
	match: MatchSummary,
	role: MatchRole,
	me: Hidden | undefined,
): {kind: 'answer' | 'fireCharge'; key: string} | undefined {
	if (!me) return undefined;
	const kind = role.mustFireCharge
		? 'fireCharge'
		: role.mustAnswer && pickModeFor(match, role, undefined, me) === 'none'
			? 'answer'
			: undefined;
	if (!kind) return undefined;
	// the commitments change with every hidden move, `acted` and `phase` with
	// what was asked: together they name this one moment of this match
	const b = match.board;
	return {
		kind,
		key: [match.id, b.turn, b.phase, b.ap, b.last, ...b.commitments].join(),
	};
}

/**
 * A match, open on the page or not, whose other player did not come: the win is
 * lost if it is not taken in time. The `key` changes every 20 seconds, to try
 * again: the chain's clock may be a little behind this one.
 */
export function winToTake(
	matches: readonly MatchSummary[],
	player: string | undefined,
	nowSeconds: number,
): {match: MatchSummary; key: string} | undefined {
	for (const match of matches) {
		const {canTakeWin, secondsLeft} = roleIn(match, player, nowSeconds);
		if (canTakeWin)
			return {match, key: `${match.id},win,${Math.floor(secondsLeft / 20)}`};
	}
	return undefined;
}
