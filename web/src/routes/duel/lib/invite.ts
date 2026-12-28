/** The link that opens a match for the person it is sent to. */
export function inviteLink(
	page: {origin: string; pathname: string},
	matchId: bigint,
): string {
	return `${page.origin}${page.pathname}?match=${matchId}`;
}

/** The match a page was opened for, from its query string. */
export function invitedMatch(search: string): bigint | undefined {
	const raw = new URLSearchParams(search).get('match');
	return raw && /^[1-9]\d{0,17}$/.test(raw) ? BigInt(raw) : undefined;
}

/**
 * Hands the link over: the phone's own share sheet where there is one, else the
 * clipboard. False when neither worked, and the player copies it by hand.
 */
export async function shareInvite(
	link: string,
	browser: Pick<Navigator, 'share' | 'clipboard' | 'maxTouchPoints'>,
	/** said with it */
	text?: string,
): Promise<'shared' | 'copied' | 'failed'> {
	if (browser.maxTouchPoints > 0 && typeof browser.share === 'function') {
		try {
			await browser.share({
				title: 'Duel in the Dark',
				url: link,
				...(text ? {text} : {}),
			});
			return 'shared';
		} catch {
			// dismissed, or refused: the clipboard is still worth a try
		}
	}
	try {
		await browser.clipboard.writeText(text ? `${text}\n${link}` : link);
		return 'copied';
	} catch {
		return 'failed';
	}
}
