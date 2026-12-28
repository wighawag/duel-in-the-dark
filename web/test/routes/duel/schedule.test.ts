import {describe, it, expect} from 'vitest';
import {
	addDays,
	agreedMessage,
	byDay,
	countdown,
	dayLabel,
	defaultOffer,
	slotsOf,
	timeLabel,
	windowOf,
} from '../../../src/routes/duel/lib/schedule';

const DAY = 86_400;
const HOUR = 3600;
const local = (text: string) => new Date(text).getTime() / 1000;

describe('offering times', () => {
	const form = {
		start: '19:00',
		end: '22:00',
		day: '2027-01-12',
		daily: true,
		until: '2027-01-15',
	};

	it('reads the form in the timezone of whoever fills it', () => {
		expect(windowOf(form)).toEqual({
			from: local('2027-01-12T19:00'),
			length: 3 * HOUR,
			count: 4,
		});
		expect(windowOf({...form, daily: false})?.count).toBe(1);
		expect(windowOf({...form, start: '22:00', end: '01:00'})?.length).toBe(
			3 * HOUR,
		);
		expect(windowOf({...form, end: '19:00'})?.length).toBe(0);
	});

	it('refuses what is no time, runs backwards or goes past seven days', () => {
		expect(windowOf({...form, start: ''})).toBeUndefined();
		expect(windowOf({...form, until: '2027-01-11'})).toBeUndefined();
		expect(windowOf({...form, until: '2027-01-18'})?.count).toBe(7);
		expect(windowOf({...form, until: '2027-01-19'})).toBeUndefined();
	});

	it('starts from tomorrow evening', () => {
		const offer = defaultOffer(new Date('2026-12-31T10:00'));
		expect([offer.day, offer.until]).toEqual(['2027-01-01', '2027-01-03']);
		expect(windowOf(offer)?.count).toBe(3);
		expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
	});
});

describe('picking one', () => {
	const from = local('2027-01-12T19:00');

	it('offers each quarter of an hour of each day, none closer than the notice', () => {
		const windows = [{from, length: HOUR, count: 2}];
		const all = slotsOf(windows, 0, from - DAY);
		expect(all.map((s) => s.at - from)).toEqual([
			...[0, 900, 1800, 2700, 3600],
			...[0, 900, 1800, 2700, 3600].map((t) => DAY + t),
		]);
		expect(byDay(all).map((d) => d.slots.length)).toEqual([5, 5]);
		expect(slotsOf(windows, 2 * HOUR, from - 2 * HOUR)[0].at).toBe(from + 900);
		expect(slotsOf(windows, 0, from + 3 * DAY)).toEqual([]);
	});

	it('offers a time two ranges share once', () => {
		const w = {from, length: HOUR, count: 1};
		expect(slotsOf([w, w], 0, 0).map((s) => s.window)).toEqual([0, 0, 0, 0, 0]);
	});
});

describe('times in words', () => {
	it('names the day and the hour of a place', () => {
		const at = Date.UTC(2026, 11, 30, 23, 30) / 1000;
		expect([dayLabel(at, 'UTC'), timeLabel(at, 'UTC')]).toEqual([
			'Wed 30 Dec',
			'23:30',
		]);
		expect(dayLabel(at, 'Asia/Tokyo')).toBe('Thu 31 Dec');
		expect(agreedMessage(at)).toContain('on Wed 30 Dec at 23:30 UTC');
	});

	it('counts down', () => {
		expect([DAY + 3 * HOUR, 2 * HOUR + 600, 252, -5].map(countdown)).toEqual([
			'1 d 3 h',
			'2 h 10 min',
			'4:12',
			'0:00',
		]);
	});
});
