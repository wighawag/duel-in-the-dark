import {describe, it, expect} from 'vitest';
import {
	inviteLink,
	invitedMatch,
	shareInvite,
} from '../../../src/routes/duel/lib/invite';

describe('the invite link', () => {
	it('opens the match it was made for', () => {
		const link = inviteLink(
			{origin: 'https://duel.example', pathname: '/duel/'},
			12n,
		);
		expect(link).toBe('https://duel.example/duel/?match=12');
		expect(invitedMatch(new URL(link).search)).toBe(12n);
	});

	it('ignores what is not a match', () => {
		for (const search of ['', '?match=', '?match=0', '?match=-1', '?match=x'])
			expect(invitedMatch(search)).toBeUndefined();
	});

	it('falls back on the clipboard when sharing is refused', async () => {
		const copied: string[] = [];
		const browser = {
			maxTouchPoints: 1,
			share: () => Promise.reject(new Error('no')),
			clipboard: {writeText: async (t: string) => void copied.push(t)},
		} as unknown as Navigator;
		expect(await shareInvite('link', browser)).toBe('copied');
		expect(copied).toEqual(['link']);
	});
});
