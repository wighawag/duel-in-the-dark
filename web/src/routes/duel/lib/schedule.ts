import type {MatchSummary} from '#lib/duel/state.js';

/**
 * AGREEING ON A TIME, as the page puts it: the creator's form into the windows
 * the contract keeps, those into the times the other player picks from, and
 * every time in words, in the timezone of whoever reads it.
 */
export type Window = MatchSummary['schedule']['windows'][number];

const DAY = 86_400;
/** The times offered inside a window, one every quarter of an hour. */
const STEP = 900;
/** A few days only: Safari forgets a site not opened for seven days, keys and all. */
export const MAX_DAYS = 7;
export const MAX_WINDOWS = 5;
/** How long the link to a match for now works. */
export const NOW_LASTS = 10 * 60;
/** Between a time being picked and its block. */
const SPARE = 60;

export const NOTICES = [
	{seconds: 15 * 60, label: '15 minutes'},
	{seconds: 3600, label: '1 hour'},
	{seconds: 2 * 3600, label: '2 hours'},
	{seconds: 12 * 3600, label: '12 hours'},
	{seconds: DAY, label: '1 day'},
] as const;

/** What the form's native inputs hold: local dates and times, as text. */
export type OfferForm = {
	start: string;
	end: string;
	day: string;
	daily: boolean;
	until: string;
};

const pad = (n: number) => String(n).padStart(2, '0');

/** `date` as a date input holds it. */
export function dateInput(date: Date): string {
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function addDays(day: string, n: number): string {
	const date = new Date(`${day}T12:00`);
	date.setDate(date.getDate() + n);
	return dateInput(date);
}

/** An evening offer to start from: tomorrow, and the two days after. */
export function defaultOffer(now: Date): OfferForm {
	const day = addDays(dateInput(now), 1);
	return {
		start: '19:00',
		end: '22:00',
		day,
		daily: true,
		until: addDays(day, 2),
	};
}

/** The window a form stands for, or nothing when it stands for none. */
export function windowOf(form: OfferForm): Window | undefined {
	const at = (day: string, time: string) =>
		Math.floor(new Date(`${day}T${time}`).getTime() / 1000);
	const from = at(form.day, form.start);
	let to = at(form.day, form.end);
	if (!Number.isFinite(from) || !Number.isFinite(to)) return undefined;
	// past midnight
	if (to < from) to += DAY;
	const count = form.daily
		? Math.round((at(form.until, '12:00') - at(form.day, '12:00')) / DAY) + 1
		: 1;
	if (!(count >= 1 && count <= MAX_DAYS)) return undefined;
	return {from, length: to - from, count};
}

export type Slot = {window: number; at: number};

/** The times that can still be picked, in order, each once. */
export function slotsOf(
	windows: readonly Window[],
	notice: number,
	now: number,
): Slot[] {
	const found = new Map<number, Slot>();
	windows.forEach((w, window) => {
		for (let day = 0; day < Math.min(w.count, 60); day++)
			for (let t = 0; t <= Math.min(w.length, DAY); t += STEP) {
				const at = w.from + day * DAY + t;
				if (at >= now + notice + SPARE && !found.has(at))
					found.set(at, {window, at});
			}
	});
	return [...found.values()].sort((a, b) => a.at - b.at);
}

export function byDay(slots: readonly Slot[]): {day: string; slots: Slot[]}[] {
	const days: {day: string; slots: Slot[]}[] = [];
	for (const slot of slots) {
		const day = dayLabel(slot.at);
		const last = days.at(-1);
		if (last?.day === day) last.slots.push(slot);
		else days.push({day, slots: [slot]});
	}
	return days;
}

/** "Wed 30 Dec" */
export function dayLabel(at: number, timeZone?: string): string {
	return new Date(at * 1000)
		.toLocaleDateString('en-GB', {
			weekday: 'short',
			day: 'numeric',
			month: 'short',
			timeZone,
		})
		.replace(',', '');
}

/** "21:00", or "9:00 PM" where that is how it is written */
export function timeLabel(at: number, timeZone?: string): string {
	return new Date(at * 1000).toLocaleTimeString(timeZone ? 'en-GB' : [], {
		hour: '2-digit',
		minute: '2-digit',
		timeZone,
	});
}

/** The reader's timezone by its city, as in "Your time (Paris)". */
export function zoneName(): string {
	const zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC';
	return (zone.split('/').at(-1) ?? zone).replaceAll('_', ' ');
}

/** "19:00 to 22:00, every day, Tue 29 Dec to Fri 1 Jan" */
export function windowLine(w: Window): string {
	const hours =
		w.length === 0
			? timeLabel(w.from)
			: `${timeLabel(w.from)} to ${timeLabel(w.from + w.length)}`;
	return w.count === 1
		? `${dayLabel(w.from)}, ${hours}`
		: `${hours}, every day, ${dayLabel(w.from)} to ${dayLabel(w.from + (w.count - 1) * DAY)}`;
}

/** "1 d 3 h", "2 h 10 min", "4:12" */
export function countdown(seconds: number): string {
	const s = Math.max(0, seconds);
	const [d, h, m] = [
		Math.floor(s / DAY),
		Math.floor(s / 3600) % 24,
		Math.floor(s / 60) % 60,
	];
	if (d) return `${d} d ${h} h`;
	if (h) return `${h} h ${m} min`;
	return `${m}:${pad(s % 60)}`;
}

/** What to send to the other player once a time is agreed. */
export function agreedMessage(at: number): string {
	return `We play Duel in the Dark on ${dayLabel(at, 'UTC')} at ${timeLabel(at, 'UTC')} UTC (${timeLabel(at)} in ${zoneName()}).`;
}
