import type {PublicClient} from 'viem';

/**
 * Waits for a transaction to be in a block, by asking for its receipt.
 *
 * NOT viem's `waitForTransactionReceipt`, which asks again only when it sees a
 * new block. A quiet chain (playnet) makes a block only when there is something
 * to put in it: when the block is announced a moment before its receipt can be
 * read, no other comes, and the player waits for the next move of anybody
 * (measured: 31 seconds).
 */
export async function receiptOf(
	publicClient: Pick<PublicClient, 'getTransactionReceipt'>,
	hash: `0x${string}`,
	{timeout = 60_000, interval = 500} = {},
): Promise<{status: 'success' | 'reverted'}> {
	const end = Date.now() + timeout;
	for (;;) {
		try {
			return await publicClient.getTransactionReceipt({hash});
		} catch (error) {
			// not in a block yet, or the node did not answer
			if (Date.now() >= end) throw error;
		}
		await new Promise((resolve) => setTimeout(resolve, interval));
	}
}
