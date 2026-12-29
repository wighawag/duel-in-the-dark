import {describe, it, expect, vi} from 'vitest';
import {readable} from 'svelte/store';
import {createAccountData} from '../../../src/lib/account/AccountData';
import {
	SECRET_FIELDS,
	createSyncedSecrets,
	type StoredSecret,
} from '../../../src/lib/zk-game/synced-secrets';
import {
	ALICE,
	BOB,
	SCOPE,
	controlledStorage,
	deployments,
} from '../account/account-data-harness';

type Secret = StoredSecret & {room: number};
const isSecret = (v: unknown): v is Secret =>
	typeof (v as Secret)?.room === 'number';
const SECRET = {commitment: '0xAB', room: 3};

/** Two devices of one player, and the service between them. */
function world() {
	let record: {data: unknown; counter: bigint} | undefined;
	return () => {
		const accountData = createAccountData({
			accountStore: readable({
				owner: ALICE,
				privateKey: `0x${'5e'.repeat(32)}` as const,
			}),
			deployments,
			clock: {now: () => Date.now()} as never,
			scopeAddress: SCOPE,
			storageAdapter: controlledStorage().adapter,
			fields: SECRET_FIELDS,
			sync: {
				adapterFactory: () => () => ({
					pull: async () => ({
						success: true as const,
						data: (record && structuredClone(record.data)) as never,
						counter: record?.counter ?? 0n,
					}),
					push: async (_: unknown, data: unknown, counter: bigint) => {
						record = {data: structuredClone(data), counter};
						return {success: true as const};
					},
				}),
			},
		});
		accountData.subscribe(() => {});
		return {
			accountData,
			secrets: createSyncedSecrets({accountData, isSecret}),
		};
	};
}

describe('the secrets in the account data', () => {
	it('reach the other device at once, as they were', async () => {
		const device = world();
		const [phone, laptop] = [device(), device()];
		await phone.accountData.ready();
		await laptop.accountData.ready();
		phone.secrets.put(ALICE, SECRET);
		expect(phone.secrets.get(ALICE, '0xab')).toEqual(SECRET);
		expect(laptop.secrets.get(ALICE, '0xab')).toBeUndefined();
		await vi.waitFor(async () => {
			await laptop.accountData.get()?.syncNow();
			expect(laptop.secrets.get(ALICE, '0xab')).toEqual(SECRET);
		});
	});

	it('are kept for the player they are of, and nobody else', async () => {
		const {accountData, secrets} = world()();
		await accountData.ready();
		secrets.put(BOB, SECRET);
		expect(secrets.get(BOB, '0xab')).toBeUndefined();
		expect(secrets.get(ALICE, '0xab')).toBeUndefined();
	});

	it('wait for nothing before the data has loaded', () => {
		const {secrets} = world()();
		expect(() => secrets.put(ALICE, SECRET)).not.toThrow();
		expect(secrets.get(ALICE, '0xab')).toBeUndefined();
	});
});
