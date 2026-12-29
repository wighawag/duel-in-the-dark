import {describe, it, expect} from 'vitest';
import {english, generateMnemonic} from 'viem/accounts';
import {
	currentPhrase,
	openPrivateLink,
	otherPlayers,
	privateLink,
	readPrivateLink,
	switchPlayer,
} from '../../../src/routes/duel/lib/private-link';

const PAGE = {origin: 'https://duel.example', pathname: '/duel/'};
const KEY = 'burner-wallet:mnemonic';

function memory(entries: Record<string, string> = {}) {
	const map = new Map(Object.entries(entries));
	return {
		getItem: (k: string) => map.get(k) ?? null,
		setItem: (k: string, v: string) => void map.set(k, v),
		removeItem: (k: string) => void map.delete(k),
	} as unknown as Storage;
}

describe('a private link', () => {
	it('carries the player, in the fragment only', () => {
		for (let i = 0; i < 50; i++) {
			const phrase = generateMnemonic(english);
			const url = new URL(privateLink(PAGE, phrase, 7n));
			expect(url.search).toBe('?match=7');
			expect(url.hash).toMatch(/^#private=[\w-]{22}$/);
			expect(readPrivateLink(url.hash)).toEqual({phrase});
		}
	});

	it('is refused when a part of it is lost or changed', () => {
		const phrase =
			'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
		const {hash} = new URL(privateLink(PAGE, phrase));
		expect(readPrivateLink(hash)).toEqual({phrase});
		expect(readPrivateLink(hash.slice(0, -1))).toEqual({phrase: undefined});
		expect(readPrivateLink(`${hash.slice(0, -1)}A`)).toEqual({
			phrase: undefined,
		});
		expect(readPrivateLink('')).toBeUndefined();
		expect(readPrivateLink('#rules')).toBeUndefined();
	});

	it('leaves the address bar, and asks before another player is replaced', () => {
		const phrase = generateMnemonic(english);
		const {hash} = new URL(privateLink(PAGE, phrase, 7n));
		const open = (localStorage: Storage, from = hash) => {
			let shown = '';
			const result = openPrivateLink({
				location: {hash: from, pathname: '/duel/', search: '?match=7'},
				history: {
					state: null,
					replaceState: (_: unknown, __: string, url: string) => (shown = url),
				} as unknown as History,
				localStorage,
			});
			return {result, shown};
		};
		expect(open(memory())).toEqual({
			result: {kind: 'new', phrase},
			shown: '/duel/?match=7',
		});
		expect(open(memory({[KEY]: phrase})).result).toEqual({kind: 'same'});
		expect(open(memory({[KEY]: 'another'})).result).toEqual({
			kind: 'other',
			phrase,
		});
		expect(open(memory(), '#private=short')).toEqual({
			result: {kind: 'broken'},
			shown: '/duel/?match=7',
		});
		expect(open(memory(), '')).toEqual({result: undefined, shown: ''});
	});
});

describe('the players of a browser', () => {
	it('are all kept, whichever plays', () => {
		const [one, two] = [generateMnemonic(english), generateMnemonic(english)];
		const storage = memory({[KEY]: one, 'burner-wallet:selected': '0x01'});
		switchPlayer(storage, two);
		expect(currentPhrase(storage)).toBe(two);
		expect(storage.getItem('burner-wallet:selected')).toBeNull();
		expect(otherPlayers(storage).map((p) => p.phrase)).toEqual([one]);
		switchPlayer(storage, two);
		switchPlayer(storage, one);
		expect(currentPhrase(storage)).toBe(one);
		expect(otherPlayers(storage).map((p) => p.phrase)).toEqual([two]);
		expect(otherPlayers(memory())).toEqual([]);
	});
});
