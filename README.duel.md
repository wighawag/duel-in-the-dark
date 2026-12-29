# duel-in-the-dark

Alien against human, somewhere on a dark ship. Each player's room, traps and Remote Charge are hidden behind a commitment that nobody, the contract included, can open; every action is proven in zero knowledge, a shot or a room effect gives the player's room away, and whatever asks the other player something (a shot, a listen, a trap going off) is answered with a proof it cannot lie in. Two hits lose, and the winner takes both stakes. A match lasts at most 30 turns, 15 each: if nobody has lost by then, whoever has taken fewer hits wins, and equal hits are a tie that gives both stakes back.

A digital take inspired by the card game *Revolver Noir* (Xavier Davidson, Button Shy), re-themed. The rules here are this game's own; nothing of the card game's text is reproduced.

It is built on [template-zk-game](https://github.com/wighawag/template-zk-game) (see [README.zk-game.md](./README.zk-game.md)): Noir circuits, a prover that runs in the browser, and the `ZKMatches` match framework.

## The ship

| room | name | moves to | can shoot into |
| --- | --- | --- | --- |
| 1 | Cryo Bay | 2, 5 | 1, 2, 4 |
| 2 | Bridge | 4, 1, 3 | 2, 4, 1, 3 |
| 3 | Science Lab | 2, 8 | 3, 2, 4 |
| 4 | Observation Gantry | 2, 7 | 4, 2, 7, 5, 6 |
| 5 | Galley | 1, 6, 7 | 5, 6, 7 |
| 6 | Mess Hall | 7, 5, 8 | 6, 7, 5 |
| 7 | Cargo Hold | 4, 8, 5, 6 | 7, 6, 5 |
| 8 | Engine Room | 7, 6, 3 | 8, 7, 6 |

Rooms 1 to 4 are the upper deck, 5 to 8 the lower. Both tables are directed ("from this room"), so a one-way path is just data.

## A turn

2 action points (3 with Stim Rations). Each action is announced; only what the rules say is revealed.

- **Move** (1): to an adjacent room, hidden.
- **Shoot** (2): reveal your room and shoot into one it can see; the other answers hit or miss, then you make a free, hidden move out of the room you gave away.
- **Listen** (1): the other names a room next to its own (its choice, but it must be true).
- **Trap** (1): set one where you stand (two at most, in two rooms; a third replaces one), or set one off from anywhere, revealing its room: the other is hit if it is there, never you.
- **Room effects**, which reveal your room:
  - Cryo Bay, *Coolant Purge* (1): whoever is in the Engine Room is hit and must move out; the Engine Room is sealed until your next turn.
  - Science Lab, *Maintenance Chute* (1): whoever is in the Galley drops to the Engine Room, silently; if it is sealed, they are hit and move out.
  - Observation Gantry, *Drop Down* (0): straight to the Galley.
  - Galley, *Stim Rations* (0): start your turn here for a third action point.
  - Cargo Hold, *Motion Tracker* (0, once a turn): a free listen, but someone on the upper deck must name their exact room.
  - Engine Room, *Remote Charge* (1): a hidden charge in any other room, outside the two-trap limit; it goes off by itself at the start of your next turn, before anything else.
- **End turn** passes what is left.

Every wait has a deadline (the last turn's too), after which anyone can end the match against whoever was being waited for (a turn whose Remote Charge is due cannot end until it goes off).

## Two players who are not there at once

A match for now starts when the other player joins, and its link works for 10 minutes. Otherwise its creator offers times (ranges, each on up to seven days in a row) and the other player accepts one of them. Neither has hidden yet: each picks a starting room later, in any order, and the match starts when both have. They may do that early and play at once, but no clock runs before the agreed time. Hiding early is not coming: whoever is missing ten minutes after the agreed time (not hidden, or first to play and nothing done yet) can lose, but only if the other player is there to take the win themselves, within ten more minutes (the page does it for a guest who has it open). Otherwise nobody wins and the stakes go back. Once the first action is taken, the usual deadlines apply. Either can cancel until a notice the creator sets, which is also the least warning a time can be accepted with. The contract side is `contracts/src/Duel/ScheduledMatches.sol`.

## The same player on another device

A guest's account is a key kept by one browser. "Continue on another device" gives a private link that carries it (`web/src/routes/duel/lib/private-link.ts`): in the fragment, so no server ever gets it, and out of the address bar once read. Whoever has that link can play as its player, which is why the page keeps it apart from the invite. A browser that already has another player asks first, and keeps both.

The rooms follow through the account data, encrypted before it leaves the browser and synced by [waxdb](https://github.com/wighawag/waxdb) (`PUBLIC_WAXDB_URL`; `web/src/lib/zk-game/synced-secrets.ts`). Each one is still written to the browser's own store first, before its transaction is sent. Two devices may have the same match open: when both do the same step, the chain takes one and the other page simply shows the board that came of it.

## Where the rules live

In the circuits. `circuits/duel/src/lib.nr` holds the ship and one function per action, each a whole-state transition: the public match state before, the public state after, both public inputs of the proof, and every field of the after-state asserted. `contracts/src/Duel/Duel.sol` holds no duel rule: it builds the before-state from storage, takes the after-state from the player, verifies, and applies the difference through `ZKMatches`. That is what lets a later state-channel layer settle a dispute with one proof and two signatures.

| circuit | proves |
| --- | --- |
| `duel_start` | a valid starting room (any of the 8) behind a commitment |
| `duel_move` | a move (1 AP), the free move after a shot, or the Drop Down |
| `duel_shoot` | the shooter's room (revealed) and a target it can see: 2 AP |
| `duel_trap` | setting or setting off a trap, setting the Remote Charge, and its going off |
| `duel_effect` | a listen, and the Coolant Purge, Maintenance Chute, Stim Rations and Motion Tracker |
| `duel_answer` | the truthful answer to any of the above, including the move a hit forces |

The contract takes every action through one function, `act(matchId, player, circuit, next, proof)`, and emits `Acted` for each, which is the match's history. The design, with every public input, is in `work/specs/accepted/milestone-d-full-card-game.md` (and its predecessor, `milestone-c-noir-parity.md`).

## Playing locally

`pnpm i`, then `pnpm start` (see below), and open `/duel/`. Changing a circuit needs `nix develop` (see README.zk-game.md).

## The playtest, online

`duel.etherplay.io` is this game on playnet, Etherplay's own chain (7529638), whose money is worth nothing. Players are guests: no wallet, no stake, and nothing to approve (`web/src/routes/duel/lib/guest.ts`, turned on by `PUBLIC_GUEST_FAUCET_API` in `web/.env.playnet`). Whoever creates a match gets a link that opens it for the other player.

- **The page**: Cloudflare Pages builds `main` (`sites.json`, made with [cf-sites](https://github.com/wighawag/cf-sites)), so every push to `main` publishes it. A change to the contracts goes to playnet first (below).
- **The contracts**: `node scripts/playnet.mjs contracts`, then commit `contracts/deployments/playnet`, which the build reads.
- **The players' gas**: a faucet worker without a captcha (`faucet/`), put there by `node scripts/playnet.mjs faucet`.
- **Try it**: `node scripts/playtest-match.mjs https://duel.etherplay.io` plays a whole match with two browser profiles, one of them a phone, and prints how long each action took.

## On a LAN box, with no internet

`nix build git+file://$PWD#lan` packages this game for [ethereum-lan-node](https://github.com/wighawag/ethereum-lan-node), a box that runs its own chain and serves games to the phones and laptops on its network, with no internet at all: the static site, built for same-host urls (the chain at `//:8545`, the faucet at `//:34010`, a burner wallet in every browser, no ENS; an env file of the web app for the `lan` mode, in `web/`, replaces those if the repository adds one), and a deploy command the box runs to put the contracts on its chain, on every boot. The build is ethereum-lan-node's `lib.mkRockethGame`, and [its README](https://github.com/wighawag/ethereum-lan-node#a-game-from-the-template-tree) says what it does; this repository carries only the call (the `lan` output of `flake.nix`, this game's own: the template it grows from carries none) and its values.

- **`nix/pnpm-deps.hash`**: after any `pnpm-lock.yaml` change, one merged from the template included, write `sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=` there and run `nix build git+file://$PWD#lan.pnpmDeps`, which fails with the right value (a build that passes proves nothing: Nix trusts a hash it has seen). `.github/workflows/lan.yml` builds the package on every push to `main` and every pull request, so a stale hash, a deploy a box could not replay (see "Deterministic deployments" in README.md) or a broken web build fails there.
- **The `"lan"` field of `package.json`**: `preBuild` compiles the circuits package's TypeScript before the contracts, `deployBin` names the box's deploy command `duel-deploy`, and `description` is the line the box's page shows.
- **Rehearse it before an event** with `bash scripts/rehearse-lan.sh`: it runs the package as a box does, on this machine's LAN address (geth from the box's genesis, the package's deploy run twice, the box's faucet, caddy with the box's rule), then the e2e suite in a browser that can resolve no other host: `faucet.e2e.ts` by default, or the suites named as arguments (`bash scripts/rehearse-lan.sh e2e/tests/duel.e2e.ts`). It needs ports 8545, 34010 and 28600 free on that address.
- **Add it to a box** as `services.ethereumLanNode.games.duel = { package = inputs.duel-in-the-dark.packages.x86_64-linux.lan; webPort = 8002; };`.

Anything the game needs at play time must come from the box: a font, an icon or a proving key fetched from a CDN is a page that breaks there. Proving needs nothing from the internet: the CRS is committed (`circuits/crs`, see README.zk-game.md).

## Cost

About 3.7 to 3.9 million gas per proven action (UltraHonk with zero knowledge), so a shot (shoot, answer, free move) is about 11.5 million, and anything that asks the other player something costs two proofs. This belongs on an L2, and a later milestone moves play into a state channel.
