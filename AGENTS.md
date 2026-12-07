# setup

`pnpm i`

# frontend

in ./web
for typescript checks: `pnpm check`
for tests: `pnpm test`

## Svelte conventions

- **`.svelte` files must be logic-less or logic-minimal.** They should only render UI and wire props/stores together. Small presentational conveniences are fine (a display formatter, a class toggle, a UI-only animation, local open/closed modal state). Anything else, business/domain logic, async calls, data fetching/derivation, non-trivial computation, filtering/sorting/aggregating domain data, network error handling, belongs in a plain `.ts` module (a helper, a store, or a service) that the component imports.

- **Never create `.svelte.ts` files.** Do not use Svelte runes (`$state`, `$derived`, `$effect`, ...) outside of `.svelte` components. Put reusable logic in plain `.ts` files and expose reactivity with Svelte stores (`writable`/`readable`/`derived` from `svelte/store`). Components consume those stores with the `$store` syntax and own any `$effect`/lifecycle wiring themselves.

- Logic lives in `.ts`, reactivity crosses the boundary as stores. Prefer factory functions that return `{subscribe, ...actions}`.

The second of these (no `.svelte.ts` file, no rune outside a `.svelte` component) is checked by `web/test/svelte-conventions-boundary.test.ts`. The first is deliberately left to review: it is about the KIND of code, not its size, and every mechanical proxy for it fires on the wrong things.

## The framework boundary

- **Only `web/src/lib/kit` may import `$app/*`.** Everything under `web/src/lib/core` takes what it needs from the framework as a parameter (`PathResolver`, `ServiceWorkerEnvironment`), and `web/src/routes/**` and the worker's entry `web/src/service-worker/index.ts` are exempt because they are the framework's own surface (SvelteKit designates the worker's entry and hands it its manifest there). The public environment comes through one module, `web/src/lib/kit/env.ts` (the only importer of `$app/env/public`), which nothing under `core/` imports. `web/test/framework-boundary.test.ts` enforces this, and `web/src/lib/kit/README.md` explains the scope, including what the rule deliberately does not cover.

- **`web/src/lib/index.ts` is where the app is composed**, which is why it may import `./kit/*` (the framework's adapters and the public environment). Anything that composes THIS app belongs there rather than in `core/`.

## Code inherited from the template

`template-svelte` is the root of a tree of templates, and a project made from any of them inherits `web/src/lib/core`, `web/src/lib/kit` and the two boundary tests above, in most cases byte-identical. Do not edit them for one project's convenience: every local edit is a conflict in each later update. A change that any project made from the same template would want belongs in that template (the highest one where it still makes sense), and comes back to the project as an update (`TEMPLATE-TREE.md` says how a project takes one).

## Ethereum

- **Onchain logic is logic.** Blockchain calls, transaction building and balance checks are among what "Svelte conventions" above keeps out of `.svelte` files: they live in plain `.ts` modules and reach components as stores (see the existing stores under `web/src/lib/**` and `web/src/routes/**/lib/stores/`).
- **`web/src/lib/deployments.ts` is generated and gitignored.** The root `prepare` script writes it on `pnpm i` when it is missing (`scripts/ensure-deployments.mjs` says from what). A `check` or test failure that names it means it is missing: run `pnpm i` again before suspecting shared code.

## Contracts

- **Deploy every contract with `deterministic: true`, and give every other transaction of a deploy script a `guard`** (`execute(..., {guard: {kind: 'call', functionName, args, equals}})`). Addresses then depend only on the init code, and a redeploy repeats no setup call; a LAN package (ethereum-lan-node's `lib.mkRockethGame`, for a game that adds its flake, see "Deterministic deployments" in README.md) relies on both to replay the deploy on a box, and refuses the build otherwise. Under CREATE2 a constructor's `msg.sender` is the factory, so never use it as the deployer. Keep the two hooks that build needs, inert without it: `path: process.env.SOLC_PATH` in `contracts/hardhat.config.ts`, and `withGuardRecording` in `contracts/rocketh/deploy.ts`.
- **The LAN package is this game's own** (`flake.nix`, built by ethereum-lan-node's `lib.mkRockethGame`; see "On a LAN box, with no internet" in README.duel.md). After any `pnpm-lock.yaml` change, one merged from the template included, write `sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=` to `nix/pnpm-deps.hash` and run `nix build git+file://$PWD#lan.pnpmDeps`, which fails with the right value (a build that passes proves nothing: Nix trusts a hash it has seen). Build `git+file://$PWD#lan` after changing a deploy script: it refuses a deploy a box could not replay. `.github/workflows/lan.yml` builds it on every push to `main` and every pull request. The package's other values are the `"lan"` field of the root `package.json`, read by ethereum-lan-node, which is where a change to how it builds belongs.

## Circuits (Noir)

- **`nargo` comes from the devshell: `nix develop` at the root.** It is not on the host PATH and must not be installed globally to work around that, because its version is pinned to match `@noir-lang/noir_js` and `@aztec/bb.js`. Run circuit commands as `nix develop --command pnpm circuits:build`.
- **Never edit `circuits/generated/`, `circuits/crs/` or `contracts/src/verifiers/` by hand.** Change the circuit, then `pnpm circuits:build`, and commit the regenerated files with the circuit change. They are committed so that nothing but a circuit change needs nargo, and `crs/` so that proving never needs the network.
- **Bump nargo, noir_js and bb.js together**, never one alone (see "Pinned together" in `README.zk-game.md`), and rerun every suite: circuits, contracts, and the web `client` project, which proves in a real browser.
- **A commitment computed in TypeScript must match the circuit's.** Both sides pin the same Poseidon2 value in a test (`commitment_is_stable` in Noir, `commits exactly like the circuit does` in TS). Keep that pair in step for every new commitment shape.
- `README.zk-game.md` explains the pipeline, the shared verifier base and the known constraints. Read it before touching any of the above.
