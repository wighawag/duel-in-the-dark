import {sha256} from 'viem';
import {english, mnemonicToAccount} from 'viem/accounts';

/**
 * GOING ON FROM ANOTHER DEVICE, for a guest: a link that carries their player.
 *
 * A guest's account is a key kept by one browser (the burner wallet's twelve
 * words). The link holds it, so whoever opens it IS that player; the rooms then
 * come through the synced account data (#lib/zk-game/synced-secrets).
 *
 * IN THE FRAGMENT, which a browser never sends to a server, and taken out of
 * the address bar as soon as it is read. Never in the query, and never beside
 * the invite: that one (./invite) is for the other player.
 */
const MARK = '#private=';
const ALPHABET =
	'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** Twelve words are 132 bits, the last four a checksum: 22 characters. */
function encode(phrase: string): string {
	let bits = 0n;
	for (const word of phrase.split(' '))
		bits = (bits << 11n) | BigInt(english.indexOf(word));
	let code = '';
	for (let i = 21n; i >= 0n; i--)
		code += ALPHABET[Number((bits >> (6n * i)) & 63n)];
	return code;
}

function decode(code: string): string | undefined {
	if (!/^[\w-]{22}$/.test(code)) return undefined;
	let bits = 0n;
	for (const c of code) bits = (bits << 6n) | BigInt(ALPHABET.indexOf(c));
	const entropy = (bits >> 4n).toString(16).padStart(32, '0');
	// a link cut short or mistyped must not open as some other player
	if (BigInt(sha256(`0x${entropy}`)) >> 252n !== (bits & 15n)) return undefined;
	return Array.from(
		{length: 12},
		(_, i) => english[Number((bits >> (11n * BigInt(11 - i))) & 2047n)],
	).join(' ');
}

export function privateLink(
	page: {origin: string; pathname: string},
	phrase: string,
	matchId?: bigint,
): string {
	const query = matchId === undefined ? '' : `?match=${matchId}`;
	return `${page.origin}${page.pathname}${query}${MARK}${encode(phrase)}`;
}

/** What a page was opened with: nothing private, a player, or a broken link. */
export function readPrivateLink(
	hash: string,
): {phrase: string | undefined} | undefined {
	return hash.startsWith(MARK)
		? {phrase: decode(hash.slice(MARK.length))}
		: undefined;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Where @etherkit/burner-wallet keeps the player of this browser. */
const CURRENT = 'burner-wallet:mnemonic';
const SELECTED = 'burner-wallet:selected';
/** The players this browser had before: a switch never loses one. */
const OTHERS = 'duel:other-players';

export type Player = {phrase: string; name: string};

export function currentPhrase(storage: Store): string | undefined {
	return storage.getItem(CURRENT) ?? undefined;
}

function otherPhrases(storage: Store): string[] {
	try {
		const list: unknown = JSON.parse(storage.getItem(OTHERS) ?? '[]');
		return Array.isArray(list)
			? list.filter((p): p is string => typeof p === 'string')
			: [];
	} catch {
		return [];
	}
}

/** The other players of this browser, by a name short enough to tell apart. */
export function otherPlayers(storage: Store): Player[] {
	return otherPhrases(storage).map((phrase) => ({
		phrase,
		name: mnemonicToAccount(phrase).address.slice(0, 8),
	}));
}

/**
 * Makes `phrase` the player of this browser, keeping the one it had. The page
 * has to be opened again after it: the wallet reads its key once.
 */
export function switchPlayer(storage: Store, phrase: string): void {
	const current = currentPhrase(storage);
	if (current === phrase) return;
	const others = otherPhrases(storage).filter((p) => p !== phrase);
	if (current && !others.includes(current)) others.push(current);
	// the one that would be lost first
	storage.setItem(OTHERS, JSON.stringify(others));
	storage.setItem(CURRENT, phrase);
	storage.removeItem(SELECTED);
}

/**
 * What the page was opened with, if it is a private link: a player where this
 * browser has none (`new`), or has another (`other`, to ask about), the one it
 * has already (`same`), or a link that lost a part (`broken`). Out of the
 * address bar at once: it is a key, to be neither seen nor copied by mistake.
 */
export function openPrivateLink(
	browser: Pick<Window, 'history' | 'localStorage'> & {
		location: Pick<Location, 'hash' | 'pathname' | 'search'>;
	},
):
	| {kind: 'new' | 'other'; phrase: string}
	| {kind: 'same' | 'broken'}
	| undefined {
	const {location, history, localStorage} = browser;
	const brought = readPrivateLink(location.hash);
	if (!brought) return undefined;
	history.replaceState(history.state, '', location.pathname + location.search);
	const {phrase} = brought;
	if (!phrase) return {kind: 'broken'};
	const current = currentPhrase(localStorage);
	if (current === phrase) return {kind: 'same'};
	return {kind: current ? 'other' : 'new', phrase};
}
