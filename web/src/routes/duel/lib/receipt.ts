import type {PublicClient} from 'viem';

/**
 * Waits for a transaction to be in a block, by asking for its receipt twice a
 * second. viem's `waitForTransactionReceipt` asks at the client's own polling
 * interval, 4 seconds here, and a new player waits for two transactions in a
 * row: on playnet this took being made ready from 5 seconds to 2.
 */
export async function receiptOf(
	publicClient: Pick<PublicClient, 'getTransactionReceipt'>,
	hash: `0x${string}`,
	{
		timeout = 60_000,
		interval = 500,
		overtaken,
	}: {
		timeout?: number;
		interval?: number;
		/**
		 * Whether the match has moved on without it: the same player, on another
		 * device, sent something else first, and this one will never be in a block.
		 */
		overtaken?: () => Promise<boolean>;
	} = {},
): Promise<{status: 'success' | 'reverted' | 'overtaken'}> {
	const end = Date.now() + timeout;
	let over = false;
	for (let tries = 1; ; tries++) {
		try {
			return await publicClient.getTransactionReceipt({hash});
		} catch (error) {
			// not in a block yet, or the node did not answer
			if (over) return {status: 'overtaken'};
			if (Date.now() >= end) throw error;
		}
		// asked now and then, and then the receipt once more: it may be this one
		// that moved the match
		if (overtaken && tries % 6 === 0)
			over = await overtaken().catch(() => false);
		await new Promise((resolve) => setTimeout(resolve, interval));
	}
}
