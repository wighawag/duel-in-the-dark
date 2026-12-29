import {describe, it, expect} from 'vitest';
import {receiptOf} from '../../../src/routes/duel/lib/receipt';

describe('waiting for a receipt', () => {
	it('asks until there is one, and gives up in the end', async () => {
		let asked = 0;
		const client = (ready: number) =>
			({
				getTransactionReceipt: async () => {
					if (++asked < ready) throw new Error('not found');
					return {status: 'success'};
				},
			}) as unknown as Parameters<typeof receiptOf>[0];
		const fast = {interval: 1, timeout: 1_000};
		expect((await receiptOf(client(3), '0x01', fast)).status).toBe('success');
		expect(asked).toBe(3);
		await expect(
			receiptOf(client(Infinity), '0x01', {interval: 1, timeout: 10}),
		).rejects.toThrow('not found');
	});

	it('stops when another device did it first, unless this one moved the match', async () => {
		let there = false;
		const client = {
			getTransactionReceipt: async () => {
				if (!there) throw new Error('not found');
				return {status: 'success'};
			},
		} as unknown as Parameters<typeof receiptOf>[0];
		const wait = (overtaken: () => Promise<boolean>) =>
			receiptOf(client, '0x01', {interval: 1, timeout: 1_000, overtaken});
		expect((await wait(async () => true)).status).toBe('overtaken');
		expect((await wait(async () => (there = true))).status).toBe('success');
	});
});
