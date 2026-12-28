import {
	answerOptions,
	canMove,
	canShoot,
	chargeDue,
	freshTurn,
	isArmed,
	isQuery,
	roomSealed,
	CARGO_HOLD,
	CRYO_BAY,
	ENGINE_ROOM,
	GALLEY,
	GANTRY,
	LIVES,
	MOVES,
	PHASE,
	ROOMS,
	ROOM_NAMES,
	SCIENCE_LAB,
	SHOTS,
	type Hidden,
	type Room,
} from 'duel-in-the-dark-circuits/duel';
import type {MatchSummary} from '#lib/duel/state.js';
import type {Ending} from './history';
import {countdown, dayLabel, timeLabel} from './schedule';

/**
 * Everything the page asks about one match from one player's point of view,
 * worked out here so that the components only render. Pure: the same match,
 * player and time always give the same answer.
 */
export type MatchRole = {
	seat: number | undefined;
	/** an open match this player could join (joining connects whoever is not) */
	canJoin: boolean;
	/** an open match with times to pick from, for whoever is not its creator */
	canAccept: boolean;
	/** an open match whose link ran out */
	expired: boolean;
	/** an open match its creator can cancel, or an agreed one before its notice */
	canCancel: boolean;
	/** a time is agreed, and this player has yet to hide */
	mustPlace: boolean;
	/** a time is agreed: who has hidden */
	placed?: {me: boolean; them: boolean};
	/** this player may spend action points or end the turn */
	myTurn: boolean;
	/** this player's Remote Charge must go off before anything else */
	mustFireCharge: boolean;
	/** this player shot and now owes the free move out of the revealed room */
	mustMoveAfterShot: boolean;
	/** the opponent asked something and this player owes a proven answer */
	mustAnswer: boolean;
	/** waiting on the opponent to answer this player's query */
	waitingForAnswer: boolean;
	/** the deadline passed: whoever was waited for can do nothing any more */
	timedOut: boolean;
	/** the match can be ended by anyone (the waited-for side loses, or nobody does) */
	canEnd: boolean;
	/** the other did not come at the agreed time: this player, being here, wins */
	canTakeWin: boolean;
	/** the time to do so is running, for one player or the other */
	winOpen: boolean;
	won: boolean;
	lost: boolean;
	/** finished with no winner (equal hits at the turn limit): stakes refunded */
	drawn: boolean;
	secondsLeft: number;
	/** hits each side has taken, from this player's point of view */
	myHits: number;
	theirHits: number;
	/** a shot in progress: where it came from and where it went */
	shot?: {from: number; into: number; byMe: boolean};
};

export function seatOf(match: MatchSummary, player: string | undefined) {
	if (!player) return undefined;
	const i = match.seats.findIndex(
		(s) => s.player.toLowerCase() === player.toLowerCase(),
	);
	return i < 0 ? undefined : i;
}

export function roleIn(
	match: MatchSummary,
	player: string | undefined,
	nowSeconds: number,
): MatchRole {
	const mine = seatOf(match, player);
	const b = match.board;
	const active = match.status === 'Active';
	const {startsAt, joinBefore, notice, windows} = match.schedule;
	const agreed = match.status === 'Agreed';
	const open = match.status === 'Open';
	// a place not taken in time ends an agreed match as a turn not taken does
	const due = agreed ? startsAt + match.turnDuration : match.deadline;
	const timedOut = (active || agreed) && nowSeconds > due;
	// who wins if the other does not come (see ScheduledMatches), and until when
	const hidden = match.seats.map((s) => !/^0x0+$/.test(s.commitment));
	const came = agreed
		? hidden.indexOf(true)
		: awaitsFirstMove(match)
			? 1 - b.actor
			: -1;
	const winOpen =
		timedOut && came >= 0 && nowSeconds <= due + match.turnDuration;
	const expired = open && joinBefore !== 0 && nowSeconds > joinBefore;
	const live = active && !timedOut;
	const actorIsMe = mine !== undefined && mine === b.actor;
	const responderIsMe = mine !== undefined && mine !== b.actor;
	const shotPending =
		active && (b.phase === PHASE.SHOT || b.phase === PHASE.MOVE_AFTER_SHOT);
	const mustFire = chargeDue(b);
	const drawn = match.status === 'Finished' && match.winner === NO_WINNER;
	return {
		seat: mine,
		canJoin: open && !expired && mine === undefined && windows.length === 0,
		canAccept: open && mine === undefined && windows.length > 0,
		expired,
		canCancel:
			(open && mine === 0) ||
			(agreed && mine !== undefined && nowSeconds + notice <= startsAt),
		mustPlace: agreed && !timedOut && mine !== undefined && !hidden[mine],
		...(agreed && mine !== undefined
			? {placed: {me: hidden[mine], them: hidden[1 - mine]}}
			: {}),
		myTurn: live && actorIsMe && b.phase === PHASE.PLAY && !mustFire,
		mustFireCharge: live && actorIsMe && b.phase === PHASE.PLAY && mustFire,
		mustMoveAfterShot: live && actorIsMe && b.phase === PHASE.MOVE_AFTER_SHOT,
		mustAnswer: live && responderIsMe && isQuery(b.phase),
		waitingForAnswer: active && actorIsMe && isQuery(b.phase),
		timedOut,
		canEnd: timedOut && !winOpen,
		canTakeWin: winOpen && mine === came,
		winOpen,
		won: match.status === 'Finished' && mine === match.winner,
		lost:
			match.status === 'Finished' &&
			!drawn &&
			mine !== undefined &&
			mine !== match.winner,
		drawn,
		secondsLeft: Math.max(
			0,
			due + (winOpen ? match.turnDuration : 0) - nowSeconds,
		),
		myHits: mine === undefined ? 0 : b.hits[mine],
		theirHits: mine === undefined ? 0 : b.hits[1 - mine],
		...(shotPending
			? {shot: {from: b.argA, into: b.argB, byMe: actorIsMe}}
			: {}),
	};
}

/** A match whose time was agreed, both hidden, and nothing done in it yet. */
export function awaitsFirstMove(match: MatchSummary): boolean {
	const {turn, last} = match.board;
	return (
		match.status === 'Active' &&
		match.schedule.startsAt !== 0 &&
		turn === 1 &&
		last === 0
	);
}

/** Under the headline while an agreed match has not begun: how long is left. */
export function waitLine(
	match: MatchSummary,
	role: MatchRole,
	nowSeconds: number,
): string | undefined {
	const {startsAt} = match.schedule;
	const left = countdown(role.secondsLeft);
	if (role.canTakeWin) return `${left} left to take the win`;
	if (role.winOpen) return `They can take the win for ${left}`;
	if (match.status !== 'Agreed')
		return awaitsFirstMove(match) && role.canEnd ? 'Nobody wins' : undefined;
	if (role.canEnd) return 'Nobody wins';
	return `${dayLabel(startsAt)}, ${timeLabel(startsAt)} · ${
		nowSeconds < startsAt
			? `in ${countdown(startsAt - nowSeconds)}`
			: `${left} left to come`
	}`;
}

/** What not coming at the agreed time means, for a player, before it happens. */
export function comeLine(
	match: MatchSummary,
	role: MatchRole,
): string | undefined {
	if (role.seat === undefined || role.timedOut) return undefined;
	const {startsAt} = match.schedule;
	const first = awaitsFirstMove(match);
	if (!first && match.status !== 'Agreed') return undefined;
	const due = first ? match.deadline : startsAt + match.turnDuration;
	const by = timeLabel(due);
	const until = timeLabel(due + match.turnDuration);
	if (!first)
		return `Be here at ${timeLabel(startsAt)}, even if you hide early. If they are missing at ${by}, you win, but only if you are here before ${until}. The same goes for them.`;
	return role.seat === match.board.actor
		? `Make your first move by ${by}, or they can take the win.`
		: `If they have not moved by ${by}, you win, but only if you are here before ${until}.`;
}

export {LIVES, ROOM_NAMES};

/** Whether the match waits for this player, for the page's title and the lobby. */
export function isMyMove(role: MatchRole): boolean {
	return (
		role.myTurn ||
		role.mustPlace ||
		role.canTakeWin ||
		role.mustAnswer ||
		role.mustMoveAfterShot ||
		role.mustFireCharge
	);
}

/** "9:05", for a deadline. */
export function clock(seconds: number): string {
	return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** `winner` of a draw (ZKMatches' NO_WINNER). */
export const NO_WINNER = 255;

// ----------------------------------------------------------------------------
// THE TURN LIMIT
// ----------------------------------------------------------------------------

/** Whether turn `turn` is the last its holder gets (its next would be past the limit). */
export function isLastTurnOfHolder(turn: number, maxTurns: number): boolean {
	return maxTurns !== 0 && turn + 2 > maxTurns;
}

/** "Turn 7/30", and whose last turn it is near the end. */
export function turnLine(match: MatchSummary, role: MatchRole): string {
	const {turn, actor} = match.board;
	if (match.status !== 'Active') return '';
	if (match.maxTurns === 0) return `Turn ${turn}`;
	const head = `Turn ${turn}/${match.maxTurns}`;
	if (!isLastTurnOfHolder(turn, match.maxTurns)) return head;
	const whose =
		role.seat === undefined
			? `seat ${actor}'s last`
			: role.seat === actor
				? 'your last'
				: 'their last';
	return `${head}, ${whose}`;
}

/** Why a finished match ended as it did, from this player's side, if known. */
export function resultLine(
	match: MatchSummary,
	role: MatchRole,
	ending?: Ending,
): string {
	const b = match.board;
	if (role.seat === undefined)
		return role.drawn ? '' : `Player ${match.winner + 1} won`;
	if (role.drawn)
		return ending?.byTimeout
			? 'Nobody was there in time'
			: 'Equal hits at the turn limit';
	const begun =
		b.turn > 1 ||
		b.last !== 0 ||
		(b.turn === 1 && match.schedule.startsAt === 0);
	if (ending?.byTimeout && !begun)
		return role.won ? 'They did not come' : 'You did not come';
	if (ending?.byTimeout)
		return role.won ? 'They ran out of time' : 'You ran out of time';
	if (b.phase === PHASE.OVER) return 'Two hits';
	return ending ? 'Fewer hits at the turn limit' : '';
}

// ----------------------------------------------------------------------------
// WHAT THE TURN HOLDER MAY DO
// ----------------------------------------------------------------------------

export type Actions = {
	move: boolean;
	shoot: boolean;
	listen: boolean;
	setTrap: boolean;
	/** both traps are set: setting one means choosing which it replaces */
	setTrapReplaces: boolean;
	detonate: boolean;
	remoteCharge: boolean;
	/** a Remote Charge set now would never go off: its setter has no next turn */
	chargeNeverGoesOff: boolean;
	dropDown: boolean;
	coolantPurge: boolean;
	maintenanceChute: boolean;
	stimRations: boolean;
	motionTracker: boolean;
};

const NOTHING: Actions = {
	move: false,
	shoot: false,
	listen: false,
	setTrap: false,
	setTrapReplaces: false,
	detonate: false,
	remoteCharge: false,
	chargeNeverGoesOff: false,
	dropDown: false,
	coolantPurge: false,
	maintenanceChute: false,
	stimRations: false,
	motionTracker: false,
};

/**
 * The actions the rules allow the turn holder right now, given its hidden
 * state (`me`, from this browser's secret). The circuits decide; this only
 * keeps the page from offering what would not prove.
 */
export function actionsFor(
	match: MatchSummary,
	role: MatchRole,
	me: Hidden | undefined,
): Actions {
	if (!role.myTurn || !me) return NOTHING;
	const b = match.board;
	const ap = b.ap;
	const here = me.room;
	const trapped = me.traps.filter((t) => t !== 0);
	return {
		move: ap >= 1,
		shoot: ap >= 2,
		listen: ap >= 1,
		setTrap: ap >= 1 && !me.traps.includes(here),
		setTrapReplaces: trapped.length === 2,
		detonate: ap >= 1 && trapped.length > 0,
		remoteCharge:
			ap >= 1 &&
			here === ENGINE_ROOM &&
			me.charge === 0 &&
			!isArmed(b, b.actor),
		chargeNeverGoesOff: isLastTurnOfHolder(b.turn, match.maxTurns),
		dropDown: here === GANTRY,
		coolantPurge: ap >= 1 && here === CRYO_BAY,
		maintenanceChute: ap >= 1 && here === SCIENCE_LAB,
		stimRations: here === GALLEY && freshTurn(b),
		motionTracker: here === CARGO_HOLD && b.tracked !== b.turn,
	};
}

// ----------------------------------------------------------------------------
// THE SHIP, as the page draws it
// ----------------------------------------------------------------------------

/**
 * What the player is choosing a room FOR: a starting room (any), a move, a
 * shot, a trap to detonate, a Remote Charge's room, the trap a new one
 * replaces, the room a listen answer names, the room to flee to after a hit
 * in the Engine Room, or nothing.
 */
export type PickMode =
	| 'start'
	| 'move'
	| 'shoot'
	| 'detonate'
	| 'charge'
	| 'replace'
	| 'reveal'
	| 'flee'
	| 'none';

/**
 * What the player set out to do that still needs a room: only which trap a third
 * one replaces, every other action being taken on the room it concerns.
 */
export type Intent = 'replace';

export type RoomKind =
	| Exclude<PickMode, 'none'>
	| 'mine'
	| 'revealed'
	| 'shotAt'
	| 'seen'
	| 'seenBefore'
	| 'near'
	| 'trap'
	| 'charged'
	| 'sealed'
	| 'idle';

export type RoomView = {
	room: Room;
	name: string;
	kind: RoomKind;
	/** the player has to choose, and may choose this one */
	pickable: boolean;
	selected: boolean;
	/** what is known to be in it, in a word each */
	marks: string[];
	/** from the room this player is in: a step away, in sight, and in sight of */
	canMove: boolean;
	canShoot: boolean;
	seesMe: boolean;
};

/** The rooms a pick mode offers. */
export function pickableRooms(
	mode: PickMode,
	match: MatchSummary | undefined,
	me: Hidden | undefined,
): number[] {
	const b = match?.board;
	const here = me?.room;
	switch (mode) {
		case 'start':
			return [...ROOMS];
		case 'move':
			return here === undefined
				? []
				: ROOMS.filter((r) => canMove(here, r) && !(b && roomSealed(b, r)));
		case 'shoot':
			return here === undefined ? [] : ROOMS.filter((r) => canShoot(here, r));
		case 'detonate':
		case 'replace':
			return me ? me.traps.filter((t) => t !== 0) : [];
		case 'charge':
			return ROOMS.filter((r) => r !== ENGINE_ROOM);
		case 'reveal':
		case 'flee': {
			if (!b || here === undefined) return [];
			const o = answerOptions(b, here);
			return o.kind === 'none' ? [] : o.rooms;
		}
		default:
			return [];
	}
}

/** The other player is there, or was so many moves ago. */
function seenMark(movesSince: number): string {
	return movesSince === 0
		? 'THEM'
		: `THEM ${movesSince} MOVE${movesSince === 1 ? '' : 'S'} AGO`;
}

/**
 * How each room looks. `me` is this player's hidden state (from this
 * browser's secret), `query` the action in progress (the room it revealed,
 * the room it targets), `seen` and `near` where the opponent was last known
 * to be, `selected` a room the player picked.
 */
export function shipView(params: {
	match?: MatchSummary;
	me: Hidden | undefined;
	mode: PickMode;
	query?: {from: number; into: number; byMe: boolean};
	seen?: number;
	/** how many times they may have moved since */
	movesSince?: number;
	near?: number;
	selected?: number;
}): RoomView[] {
	const {match, me, mode, query, seen, near, selected} = params;
	const movesSince = params.movesSince ?? 0;
	const pickable = new Set(pickableRooms(mode, match, me));
	const b = match?.board;
	// where the player stands, or would start
	const here = me?.room ?? (mode === 'start' ? selected : undefined);
	return ROOMS.map((room) => {
		const isSealed = !!b && roomSealed(b, room);
		const marks = [
			...(room === me?.room ? ['YOU'] : []),
			...(room === seen ? [seenMark(movesSince)] : []),
			...(room === near ? ['NEXT TO THEM'] : []),
			...(me?.traps.includes(room) ? ['TRAP'] : []),
			...(me?.charge === room ? ['BOMB'] : []),
			...(isSealed ? ['SEALED'] : []),
		];
		const other = here !== undefined && room !== here;
		let kind: RoomKind = 'idle';
		if (room === me?.room) kind = 'mine';
		else if (pickable.has(room)) kind = mode as RoomKind;
		else if (query && !query.byMe && room === query.from) kind = 'revealed';
		else if (query && room === query.into) kind = 'shotAt';
		else if (room === seen) kind = movesSince ? 'seenBefore' : 'seen';
		else if (room === near) kind = 'near';
		else if (me?.traps.includes(room)) kind = 'trap';
		else if (me?.charge === room) kind = 'charged';
		else if (isSealed) kind = 'sealed';
		return {
			room,
			name: ROOM_NAMES[room],
			kind,
			pickable: pickable.has(room),
			selected: selected === room,
			marks,
			canMove: other && canMove(here, room) && !isSealed,
			canShoot: other && canShoot(here, room),
			seesMe: other && canShoot(room, here),
		};
	});
}

/** What clicking a room does in a match, given what the player chose to do. */
export function pickModeFor(
	match: MatchSummary,
	role: MatchRole,
	intent: Intent | undefined,
	me: Hidden | undefined,
): PickMode {
	if (role.mustMoveAfterShot) return 'move';
	if (role.mustAnswer) {
		if (me === undefined) return 'none';
		const o = answerOptions(match.board, me.room);
		return o.kind === 'reveal' ? 'reveal' : o.kind === 'flee' ? 'flee' : 'none';
	}
	const can = actionsFor(match, role, me);
	return intent === 'replace' && can.setTrap && can.setTrapReplaces
		? 'replace'
		: 'none';
}

/**
 * The action in progress, for the ship: the room it revealed (`from`, 0 if
 * none) and the room it targets (`into`, 0 if none).
 */
export function queryOf(
	match: MatchSummary,
	role: MatchRole,
): {from: number; into: number; byMe: boolean} | undefined {
	const b = match.board;
	if (match.status !== 'Active') return undefined;
	if (!isQuery(b.phase) && b.phase !== PHASE.MOVE_AFTER_SHOT) return undefined;
	if (b.phase === PHASE.LISTEN) return undefined;
	return {from: b.argA, into: b.argB, byMe: role.seat === b.actor};
}

/** What was done to this player, while the answer is theirs to give. */
const ASKED: Record<number, (b: MatchSummary['board']) => string> = {
	[PHASE.SHOT]: (b) => `They shot into the ${ROOM_NAMES[b.argB as Room]}`,
	[PHASE.DETONATION]: (b) =>
		`A trap went off in the ${ROOM_NAMES[b.argB as Room]}`,
	[PHASE.CHARGE]: (b) => `A bomb went off in the ${ROOM_NAMES[b.argB as Room]}`,
	[PHASE.PURGE]: () => 'They purged the Engine Room',
	[PHASE.CHUTE]: () => 'They opened the chute under the Galley',
	[PHASE.TRACKER]: () => 'They are tracking you',
	[PHASE.LISTEN]: () => 'They are listening',
};

/** The one thing to read: what this player has to do now, in a few words. */
export function statusLine(
	match: MatchSummary,
	role: MatchRole,
	mode: PickMode = 'none',
): string {
	if (match.status === 'Open') {
		if (role.expired) return 'This link ran out';
		if (role.canAccept) return 'Pick a time to play';
		return role.canCancel ? 'Send the link' : 'Choose where to hide';
	}
	if (match.status === 'Cancelled') return 'Cancelled';
	if (match.status === 'Finished')
		return role.won
			? 'You won!'
			: role.lost
				? 'You lost'
				: role.drawn
					? 'A tie'
					: 'Match over';
	if (role.canTakeWin) return 'They did not come';
	if (role.timedOut) return 'Time is up';
	if (match.status === 'Agreed') {
		if (role.mustPlace) return 'Choose where to hide';
		return role.placed ? 'Waiting for them to hide…' : 'Taken by two others';
	}
	if (role.mustAnswer) {
		if (mode === 'reveal') return 'They listen. Tap a room next to you';
		if (mode === 'flee') return 'Hit! Tap a room to escape to';
		return ASKED[match.board.phase]?.(match.board) ?? 'They ask something';
	}
	if (role.waitingForAnswer) return 'Waiting for them…';
	if (role.mustFireCharge) return 'Your bomb goes off';
	if (role.mustMoveAfterShot) return 'They saw you. Tap a room to move to';
	if (mode === 'replace') return 'Tap the trap to replace';
	if (role.myTurn) return 'Your turn. Tap a room';
	return 'Their turn…';
}
