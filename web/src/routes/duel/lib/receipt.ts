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
