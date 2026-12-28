import {PUBLIC_GUEST_FAUCET_API} from '#lib/kit/env.js';
import {CHROME, type SurfaceChrome} from '#lib/ui/chrome.js';
import GuestNavbar from './GuestNavbar.svelte';

// A guest has no wallet and no money, which is what the app's own bar is about.
export const load = (): {surfaceChrome?: SurfaceChrome} =>
	PUBLIC_GUEST_FAUCET_API
		? {surfaceChrome: {navbar: GuestNavbar, bars: CHROME}}
		: {};
