import {defineSchema, map} from 'synqable';
import type {AccountDataStore} from '#lib/account/AccountData.js';

/**
 * A match game's secrets, in the account data too: encrypted, and on each of
 * the player's devices where the account data syncs (`PUBLIC_WAXDB_URL`).
 *
 * BESIDE THE LOCAL STORE (./secrets), NOT IN PLACE OF IT: that one is written
 * at once, before a transaction is sent, and never waits for anything. This one
 * carries the same secret to the other devices, a moment later.
 *
 * Keyed by commitment, like it, and a secret never changes, so two devices
 * writing at once always merge.
 */
export type StoredSecret = {commitment: string};

/** The field, handed to `createAccountData` (context/core.ts). */
export const SECRET_FIELDS = {
	schema: defineSchema({secrets: map<StoredSecret>()}),
	defaults: () => ({secrets: {}}),
};
export type SecretFields = typeof SECRET_FIELDS.schema;

/** Longer than any match: agreed a week ahead, then thirty turns. */
const KEPT_MS = 30 * 24 * 3600 * 1000;
/** Between two requests for what another device may have written. */
const FETCH_EVERY_MS = 3_000;

export type SyncedSecrets<T extends StoredSecret> = {
	get(player: string, commitment: string): T | undefined;
	put(player: string, secret: T): void;
	/** Asks for what the other devices wrote; at most every few seconds. */
	fetch(): Promise<void>;
};

export function createSyncedSecrets<T extends StoredSecret>(params: {
	accountData: Pick<AccountDataStore<SecretFields>, 'writer' | 'get'>;
	isSecret(value: unknown): value is T;
	now?: () => number;
}): SyncedSecrets<T> {
	const {accountData, isSecret, now = Date.now} = params;
	const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

	/** The player's own account data, once loaded; never another account's. */
	function dataOf(player: string) {
		const writer = accountData.writer();
		return writer && same(writer.account, player) ? writer : undefined;
	}
	const sync = async () => {
		await accountData
			.get()
			?.syncNow()
			.catch(() => {});
	};

	let fetched = -Infinity;
	return {
		get(player, commitment) {
			const stored =
				dataOf(player)?.read().secrets[commitment.toLowerCase()] ?? undefined;
			if (!stored) return undefined;
			const {deleteAt: _, ...secret} = stored;
			return isSecret(secret) ? secret : undefined;
		},
		put(player, secret) {
			const data = dataOf(player);
			const key = secret.commitment.toLowerCase();
			if (!data || data.read().secrets[key]) return;
			data.addItem('secrets', key, secret, {
				deleteAt: now() + KEPT_MS,
				immediate: true,
			});
			// now, not after the debounce: a phone may be put away at once
			void sync();
		},
		async fetch() {
			if (now() - fetched < FETCH_EVERY_MS) return;
			fetched = now();
			await sync();
		},
	};
}
