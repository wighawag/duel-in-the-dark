import type {Room} from 'duel-in-the-dark-circuits/duel';

/**
 * The ship as a plan that reads: every passage of the rules' MOVES is one
 * corridor, and no two cross. Pure data; Ship.svelte draws it, and a test holds
 * it to the rules.
 */
export const VIEWBOX = '0 0 360 340';
export const ROOM_SIZE = {width: 106, height: 58};

/** The middle of each room: 1 to 4 on the upper deck, 5 to 8 on the lower. */
export const ROOM_AT: Record<Room, readonly [number, number]> = {
	1: [58, 42],
	2: [180, 42],
	3: [302, 42],
	4: [180, 122],
	5: [58, 216],
	7: [180, 216],
	8: [302, 216],
	6: [180, 298],
};

export const DECKS = [
	{name: 'UPPER DECK', y: 2, height: 160},
	{name: 'LOWER DECK', y: 176, height: 162},
] as const;

/** The corridors, each between two rooms, `via` a corner where it turns. */
export const CORRIDORS: readonly {
	rooms: readonly [Room, Room];
	via?: readonly [number, number];
}[] = [
	{rooms: [1, 2]},
	{rooms: [2, 3]},
	{rooms: [2, 4]},
	{rooms: [1, 5]},
	{rooms: [3, 8]},
	{rooms: [4, 7]},
	{rooms: [5, 7]},
	{rooms: [7, 8]},
	{rooms: [7, 6]},
	{rooms: [5, 6], via: [58, 298]},
	{rooms: [8, 6], via: [302, 298]},
];

export function corridorPoints(c: (typeof CORRIDORS)[number]): string {
	const [a, b] = c.rooms;
	return [ROOM_AT[a], ...(c.via ? [c.via] : []), ROOM_AT[b]]
		.map((p) => p.join(','))
		.join(' ');
}
