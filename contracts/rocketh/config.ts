// ----------------------------------------------------------------------------
// Typed Config
// ----------------------------------------------------------------------------
import type {
	EnhancedEnvironment,
	UnknownDeployments,
	UserConfig,
} from 'rocketh/types';

// this one provide a protocol supporting private key as account
import {privateKey} from '@rocketh/signer';

// we define our config and export it as "config"
export const config = {
	accounts: {
		deployer: {
			default: 0,
		},
		admin: {
			default: 1,
			// one key deploys there, and the money is worth nothing
			playnet: 0,
		},
	},
	environments: {
		localhost: {
			chain: 31337,
			overrides: {
				autoMine: true,
			},
		},
		playnet: {
			chain: 7529638,
		},
	},
	// Chain properties are exported with the deployments and read by the web app
	// (see web/src/lib/context/config.ts). Uncomment to denominate the local
	// signer's gas balance as CREDITS - "12 credits" instead of "0.0012 ETH" -
	// so a player reads how many moves they can still make rather than a wei
	// figure. See web/src/lib/core/connection/credits.ts.
	//
	// BOTH are required, and neither is defaulted: half a configuration would
	// produce a confident, wrong move count, so the app falls back to showing
	// native currency unless it knows what an action actually costs.
	//
	// chains: {
	// 	31337: {
	// 		properties: {
	// 			// The worst gas price this chain is expected to charge, in wei.
	// 			// A string, because a mainnet-scale value does not survive JSON as
	// 			// a number. Pessimistic on purpose: it makes the credit count a
	// 			// floor the player always gets, rather than one that drifts down
	// 			// with the mempool while they sit still.
	// 			expectedWorstGasPrice: '1000000000',
	// 			// Gas one credit buys, i.e. what a single user action costs. Sum
	// 			// the worst-case gas of the transactions one move sends.
	// 			creditsGasMultiplier: 100000,
	// 			// Credits per top-up. Optional; defaults to 100.
	// 			creditsPerTopUp: 100,
	// 		},
	// 	},
	// },
	// A LAN box (github:wighawag/ethereum-lan-node) needs no entry here: its LAN
	// package (lib.mkRockethGame, see flake.nix) describes the box's chain
	// (19216801) in the export itself. It has no credits yet: give it an entry
	// with `properties` like 31337's once its gas price is known (the export
	// keeps them).
	chains: {
		// Etherplay's own chain, whose money is worth nothing: a block when there
		// is something to put in it, and a base fee of a few wei.
		7529638: {
			info: {
				id: 7529638,
				name: 'playnet',
				nativeCurrency: {name: 'Ether', symbol: 'ETH', decimals: 18},
				rpcUrls: {default: {http: ['https://playnet.etherplay.io']}},
				blockExplorers: {
					default: {
						name: 'playnet explorer',
						url: 'https://explorer.playnet.etherplay.io',
					},
				},
				testnet: true,
			},
			properties: {
				expectedWorstGasPrice: '1000000',
				creditsGasMultiplier: 4000000,
				creditsPerTopUp: 50,
			},
		},
		// One credit is one PROVEN action: the UltraHonk verifier costs 3.5 to 4
		// million gas (README.zk-game.md), measured at ~3.8M on the dev chain.
		// Without this a top-up falls back to DEFAULT_TOP_UP_CEILING (0.01 ETH),
		// which bought two actions before the player was asked to pay again.
		31337: {
			properties: {
				// The dev node charges a 1 gwei tip on a near zero base fee; twice
				// that, so the credit count is a floor the player always gets.
				expectedWorstGasPrice: '2000000000',
				creditsGasMultiplier: 4000000,
				// 50 x 4M gas x 2 gwei = 0.4 ETH a top-up: a whole match (30 turns)
				// for one player, and well within one faucet claim (1 ETH).
				creditsPerTopUp: 50,
			},
		},
	},
	data: {},
	signerProtocols: {
		privateKey,
	},
} as const satisfies UserConfig;

// then we import each extensions we are interested in using in our deploy script or elsewhere

// this one provide a deploy function
import * as deployExtension from '@rocketh/deploy';
// this one provide read,execute functions
import * as readExecuteExtension from '@rocketh/read-execute';
// this one provide a deployViaProxy function that let you declaratively
//  deploy proxy based contracts
import * as deployProxyExtension from '@rocketh/proxy';
// this one provide a viem handle to clients and contracts
import * as viemExtension from '@rocketh/viem';

// and export them as a unified object
const extensions = {
	...deployExtension,
	...readExecuteExtension,
	...deployProxyExtension,
	...viemExtension,
};
export {extensions};

// then we also export the types that our config ehibit so other can use it

type Extensions = typeof extensions;
type Accounts = typeof config.accounts;
type Data = typeof config.data;
type Environment = EnhancedEnvironment<
	Accounts,
	Data,
	UnknownDeployments,
	Extensions
>;

export type {Extensions, Accounts, Data, Environment};
