import {defineEnvVars} from '@sveltejs/kit/env';

/** What the /duel page's guest play reads (routes/duel/lib/guest.ts). */
export const variables = defineEnvVars({
	PUBLIC_GUEST_FAUCET_API: {
		public: true,
		static: true,
		description:
			'The API of a faucet without a captcha. When set, players play as guests: a key in the browser, funded by it, and no wallet. Only for a chain whose money is worth nothing.',
	},
});
