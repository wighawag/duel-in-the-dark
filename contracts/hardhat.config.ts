import type {HardhatUserConfig} from 'hardhat/config';

import HardhatNodeTestRunner from '@nomicfoundation/hardhat-node-test-runner';
import HardhatViem from '@nomicfoundation/hardhat-viem';
import HardhatNetworkHelpers from '@nomicfoundation/hardhat-network-helpers';
import HardhatKeystore from '@nomicfoundation/hardhat-keystore';

import HardhatDeploy from 'hardhat-deploy';
import HardhatExternalArtifactsPlugin from 'hardhat-external-artifacts';
import {
	addForkConfiguration,
	addNetworksFromEnv,
	addNetworksFromKnownList,
	localDevChainId,
} from 'hardhat-deploy/helpers';

const config: HardhatUserConfig = {
	plugins: [
		HardhatNodeTestRunner,
		HardhatViem,
		HardhatNetworkHelpers,
		HardhatKeystore,
		HardhatDeploy,
		HardhatExternalArtifactsPlugin,
	],
	solidity: {
		profiles: {
			default: {
				version: '0.8.28',
				// A solc to use instead of downloading one, for a build with no
				// network: a LAN package (ethereum-lan-node's lib.mkRockethGame,
				// for a game that adds its flake) gives it the official WASM
				// build. Keep it in step with `version`. Hardhat has no other way
				// to take a compiler, so this line stays in every repo that
				// builds one.
				path: process.env.SOLC_PATH || undefined,
				// OPTIMISED, unlike the stem's default: Duel unoptimised is over
				// the 24,576-byte code limit (EIP-170) since @etherplay/delegation
				// 0.2.0 added resignDelegate (24,956 bytes; 18,144 optimised), and an
				// embedded chain enforces the limit, so the web suites could not
				// deploy it. The same settings as production, so the tests deploy
				// what ships.
				settings: {
					optimizer: {
						enabled: true,
						runs: 999999,
					},
				},
			},
			production: {
				version: '0.8.28',
				path: process.env.SOLC_PATH || undefined,
				settings: {
					optimizer: {
						enabled: true,
						runs: 999999,
					},
				},
			},
		},
	},
	networks:
		// This add the fork configuration for chosen network
		addForkConfiguration(
			// this add a network config for all known chain using kebab-cases names
			// Note that MNEMONIC_<network> (or MNEMONIC if the other is not set) will
			// be used for account
			// Similarly ETH_NODE_URI_<network> will be used for rpcUrl
			// Note that if you set these env variable to have the value: "SECRET" it will be like using:
			//  configVariable('SECRET_ETH_NODE_URI_<network>')
			//  configVariable('SECRET_MNEMONIC_<network>')
			addNetworksFromKnownList(
				// this add network for each respective env var found (ETH_NODE_URI_<network>)
				// it will also read MNEMONIC_<network> to populate the accounts
				// And like above it will use configVariable if set to SECRET
				addNetworksFromEnv(
					// and you can add in your specific network here
					{
						// Etherplay's own chain, whose money is worth nothing. Its key
						// comes from outside the repo: scripts/playnet.mjs
						playnet: {
							type: 'http',
							chainType: 'l1',
							url: 'https://playnet.etherplay.io',
							accounts: process.env.FUND_KEY ? [process.env.FUND_KEY] : [],
						},
						default: {
							type: 'edr-simulated',
							chainType: 'l1',
							accounts: {
								mnemonic: process.env.MNEMONIC || undefined,
							},
						},
						local: {
							type: 'edr-simulated',
							chainType: 'l1',
							// The dev node's chain id, from DEV_CHAIN_ID: unset or
							// empty keeps 31337; `fresh` gives a new id in rocketh's
							// local dev range on every start, so a browser wallet
							// meets a chain it has no stale nonce for (see
							// dev/README.md, "A fresh chain id on every start"). Anything
							// but a dev id is refused, so a typo cannot give the dev
							// node a real network's id. Read on every load of this
							// file, but only `node:local` uses this network: the
							// deploy reads the id from the node.
							chainId: localDevChainId(),
							accounts: {
								mnemonic: process.env.MNEMONIC || undefined,
							},
							// this prevent EDR from not mining tx that fails
							throwOnTransactionFailures: false,
							mining: {
								interval: 3000,
							},
						},
					},
				),
			),
		),
	paths: {
		// `src` is production code only. Tests live under `test`, split by the
		// language they are written in: Solidity tests exercise a contract from
		// inside the EVM (cheatcodes, storage slots, fuzzing), TypeScript ones
		// exercise it the way the app does, across the ABI boundary.
		sources: ['src'],
		tests: {
			solidity: 'test/solidity',
			nodejs: 'test/js',
		},
	},
	generateTypedArtifacts: {
		destinations: [
			{
				folder: './generated',
				mode: 'typescript',
			},
		],
	},
	externalArtifacts: {
		modules: ['@rocketh/proxy/artifacts'],
	},
};

export default config;
