import type {TypedDeployments} from '#lib/deployments-store.js';
import type {CoreServices} from '#lib/context/core.js';
import type {SignerGrant} from '#lib/ui/delegation/grant.js';
import type {Component} from 'svelte';
import type {ConnectionFlowViews} from '#lib/core/connection/connection-flow-state.js';
import {PUBLIC_GUEST_FAUCET_API} from '#lib/kit/env.js';
import NoView from './NoView.svelte';
import {createDuelState, type DuelStateStore} from './state.js';

/**
 * THIS APP'S HALF OF THE CONTEXT: duel-in-the-dark's, reached through the
 * `#app-specific` import (web/package.json) in place of template-zk-game's
 * reference game (`lib/game/`, deliberately not carried: see
 * .offshoot-omissions). It exports what that module exported.
 */

/**
 * The app's main page, here the game: its name and page, for the inherited
 * navbar (`name`) and the home page's button (`homeLink`), both to `route`.
 */
export const MAIN_PAGE = {
	name: 'Duel in the Dark',
	route: '/duel/',
	homeLink: 'Play Duel in the Dark',
} as const;

/**
 * WHAT THIS APP'S BROWSER KEY IS FOR, in the sentences of ui/delegation/grant.ts.
 * Stakes and withdrawals still go through the wallet, see #lib/zk-game/send.js.
 */
export const SIGNER_GRANT: SignerGrant = {
	action: 'play your turns',
	// A game: the template's default headline ("act for you") is generic.
	headline: 'Let this browser play for you',
};

/**
 * The duel's own app-wide components, mounted once by
 * `context/AcrossPages.svelte` before its modals, and its own views for the
 * connection flow's modals (jolly-roger's seams, `context/app.ts` there says
 * what each is). None here: every modal is core's.
 */
export const APP_OVERLAYS: Component[] = [];
//
// EXCEPT FOR GUESTS, whose wallet is a key in this browser that asks nobody
// anything: what these four say ("accept the request in your wallet") is about
// nothing, and the page says itself that it is getting ready. A failure, and
// anything a guest could answer, is still core's to show.
export const CONNECTION_FLOW_VIEWS: ConnectionFlowViews =
	PUBLIC_GUEST_FAUCET_API
		? {
				waitingForConnection: NoView,
				confirmSignIn: NoView,
				waitingForSignature: NoView,
				walletPrompt: NoView,
			}
		: {};

export function createAppContext(core: CoreServices): AppMembers {
	const onchainState = createDuelState({
		publicClient: core.publicClient,
		deployments: core.deployments,
		account: core.account,
		...(core.chainFetchGate ? {fetchGate: core.chainFetchGate} : {}),
	});
	return {onchainState};
}

export type AppMembers = {
	onchainState: DuelStateStore;
};

/** Which contract a browser's operation records belong to: the game's proxy. */
export function operationScope(deployments: TypedDeployments): `0x${string}` {
	return deployments.contracts.Duel.address;
}

/**
 * Where this browser's signer is authorised to act for the player: the game
 * contract, which adopted `UsingDelegation` (via ZKMatches).
 */
export function delegationRegistry(
	deployments: TypedDeployments,
): `0x${string}` {
	return deployments.contracts.Duel.address;
}
