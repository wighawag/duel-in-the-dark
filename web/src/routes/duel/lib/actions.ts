import {
	ROOM_NAMES,
	SHOTS,
	canMove,
	canShoot,
	roomSealed,
	type Hidden,
	type Room,
} from 'duel-in-the-dark-circuits/duel';
import type {MatchSummary} from '#lib/duel/state.js';
import type {Actions} from './view';

/**
 * WHAT A PLAYER CAN DO, ROOM BY ROOM: they tap a room, and see what can be done
 * there from where they stand. What acts on no room in particular (a listen, a
 * trap, the room's own effect) belongs to the room they stand in.
 */
export type RoomActionId =
	| 'move'
	| 'shoot'
	| 'detonate'
	| 'remoteCharge'
	| 'listen'
	| 'setTrap'
	| 'coolantPurge'
	| 'maintenanceChute'
	| 'dropDown'
	| 'stimRations'
	| 'motionTracker';

export type RoomAction = {
	id: RoomActionId;
	label: string;
	/** what it does, in a few words */
	hint: string;
	/** action points */
	cost: number;
	/** it tells the other player where this one is */
	reveals: boolean;
	enabled: boolean;
};

const EFFECTS: Partial<
	Record<
		number,
		Pick<RoomAction, 'id' | 'label' | 'hint' | 'cost'> & {rule: string}
	>
> = {
	1: {
		id: 'coolantPurge',
		label: 'Coolant Purge',
		hint: 'Hits the Engine Room',
		rule: 'hits the Engine Room',
		cost: 1,
	},
	3: {
		id: 'maintenanceChute',
		label: 'Maintenance Chute',
		hint: 'Galley falls to the Engine Room',
		rule: 'drops the Galley into the Engine Room',
		cost: 1,
	},
	4: {
		id: 'dropDown',
		label: 'Drop Down',
		hint: 'Go to the Galley',
		rule: 'go straight to the Galley',
		cost: 0,
	},
	5: {
		id: 'stimRations',
		label: 'Stim Rations',
		hint: '1 more action point',
		rule: '1 more action point, at the start of a turn',
		cost: 0,
	},
	7: {
		id: 'motionTracker',
		label: 'Motion Tracker',
		hint: 'Listen. Exact on the upper deck',
		rule: 'a free listen, exact on the upper deck',
		cost: 0,
	},
	8: {
		id: 'remoteCharge',
		label: 'Remote Charge',
		hint: 'Goes off on your next turn',
		rule: 'puts a bomb in any other room',
		cost: 1,
	},
};

/** What `room` is good for, for whoever taps it: its effect and its sights. */
export function roomInfo(room: number): {
	name: string;
	effect?: string;
	shoots: string[];
} {
	const effect = EFFECTS[room];
	return {
		name: ROOM_NAMES[room as Room],
		...(effect ? {effect: `${effect.label}: ${effect.rule}`} : {}),
		shoots: SHOTS[room as Room]
			.filter((r) => r !== room)
			.map((r) => ROOM_NAMES[r]),
	};
}

/** The actions `room` offers to the turn holder, who stands in `me.room`. */
export function roomActions(params: {
	match: MatchSummary;
	can: Actions;
	me: Hidden;
	room: number;
}): RoomAction[] {
	const {match, can, me, room} = params;
	const here = me.room;
	const list: RoomAction[] = [];
	if (room === here) {
		list.push({
			id: 'listen',
			label: 'Listen',
			hint: 'They name a room next to them',
			cost: 1,
			reveals: false,
			enabled: can.listen,
		});
		if (!me.traps.includes(here))
			list.push({
				id: 'setTrap',
				label: 'Set a trap',
				hint: can.setTrapReplaces
					? 'Replaces one of your two'
					: 'Here, to set off later',
				cost: 1,
				reveals: false,
				enabled: can.setTrap,
			});
		const effect = EFFECTS[here];
		// the charge is put in another room: it is offered there
		if (effect && effect.id !== 'remoteCharge') {
			const {id, label, hint, cost} = effect;
			list.push({
				id,
				label,
				hint,
				cost,
				reveals: true,
				enabled: can[id as keyof Actions],
			});
		}
	} else if (canMove(here, room)) {
		list.push({
			id: 'move',
			label: 'Move here',
			hint: roomSealed(match.board, room)
				? 'Sealed for now'
				: 'They do not see it',
			cost: 1,
			reveals: false,
			enabled: can.move && !roomSealed(match.board, room),
		});
	}
	if (canShoot(here, room))
		list.push({
			id: 'shoot',
			label: `Shoot ${room === here ? 'this room' : `the ${ROOM_NAMES[room as Room]}`}`,
			hint: 'Then you move, free',
			cost: 2,
			reveals: true,
			enabled: can.shoot,
		});
	if (me.traps.includes(room))
		list.push({
			id: 'detonate',
			label: 'Detonate',
			hint: 'Hits them if they are here',
			cost: 1,
			reveals: false,
			enabled: can.detonate,
		});
	if (can.remoteCharge && room !== here)
		list.push({
			id: 'remoteCharge',
			label: 'Remote Charge',
			hint: can.chargeNeverGoesOff
				? 'Too late to go off'
				: 'Goes off on your next turn',
			cost: 1,
			reveals: true,
			enabled: true,
		});
	return list;
}
