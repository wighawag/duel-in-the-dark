---
title: duel-in-the-dark, milestone F (a state channel)
type: spec
status: proposed
created: 2026-12-29
extends: work/specs/accepted/milestone-e-turn-limit.md
decides-with: jolly-roger work branch, repos/template-zk-game/docs/plans/zk-game-framework.md ("the circuit is the rules; a state channel comes later")
touches: contracts/, circuits/src (TypeScript only), web/, a new relay worker. No circuit changes.
---

# Spec: play off chain, settle on chain

## In short

Two players open a match on chain with their stakes, then play the whole of it by sending each other signed moves with their proofs. The chain is used again only to pay the winner, or when one of them stops answering or cheats. Then the match goes on there, from the last position both signed, under the rules that exist today.

An old position is dealt with as Ronan proposed: whoever posts one is shown a newer position that they signed themselves, and loses for it. Three things have to be added to make that enough, see "Old positions".

## Why

| | today | with the channel, no dispute |
| --- | --- | --- |
| proofs checked on chain | about 40 for a median match (12 to 15 turns, about 3 proven actions each) | 2, one starting room each |
| gas | about 120 to 145 million | about 6 million, plus closing (a signature check and a payout, not measured yet) |
| a move | 1.5 to 2 s, about 1 s of it the chain | proving, one message, one check |

A shot's proof is 6,080 bytes. On the development machine, in Node, making one takes 70 to 90 ms and checking one 20 to 30 ms. On a phone, players already make proofs in the playtest without a noticeable wait (Ronan, on a Pixel 8a in Firefox), and the channel only adds checking the other player's, about a third of that work.

On playnet gas costs nothing, so players would only notice the speed. The channel is for a chain where gas and stakes are real.

## The position, and what is signed

A **position** is the `State` the circuits already use (16 public fields), after the turn has passed if it had to. Players sign, as EIP-712 typed data (so for one chain and one contract):

```
Position { matchId, epoch, step, stateHash }
```

- `step` goes up by one with every action, answer or end of turn.
- `epoch` goes up by one each time the match is put on chain. A signature is only good for its own epoch, so play can move back off chain without old signatures causing harm.

**The signing key is fixed when the match is opened or joined**, one per player, stored with the match. It is the browser's signer that exists today. It must not be looked up through the delegation at dispute time: a player could then withdraw the delegation in the middle of a match, and everything they had signed would become worthless.

## Playing

The player whose move it is:

1. makes the proof, stores the new secret and the new position, then signs step `n+1`;
2. sends the state, the proof and the signature.

The other one checks that it is step `n+1`, that the proof holds against step `n`, and signs the same position back. When the next step is theirs, both go in one message.

**Ending a turn has no proof.** Passing the turn (its number, the action points, the 30-turn limit) is done by Solidity today. The TypeScript client needs the same function, tested against the contract.

A player never signs what they have not checked, and stores what they signed before they send it.

## Ending

- **Two hits.** The last step is the loser's own answer, which they signed. That alone is their admission, so the winner is paid at once. There is nothing newer than a finished match, so no waiting time is needed.
- **The turn limit.** Paid at once with both signatures.
- **The loser goes silent instead.** The winner posts the last position plus their own last step. The loser has to answer on chain, with a proof that cannot lie, or runs out of time. They lose either way.

## Posting a position

`post(matchId, position, both signatures, my next step?)` puts the match on chain:

- the position must be of the current epoch and signed by both. The position the match starts from needs no signature, the chain has it;
- if it is the poster's move, their step must come with it, with its proof;
- the board is loaded, the step goes through the same code as `act`, and the clock runs for whoever has to move next. From there on the match is what it is today: `act`, `endTurn`, `claimTimeout`.

**The step has to be part of the post.** Suppose I signed step 8, you never replied, and I post step 7 alone. You could then show my signature on step 8 as "newer" and win, though I did nothing wrong. Posted together, step 8 is what I posted.

**Going back off chain:** both sign a position of the new epoch, and `resume` stores it and stops the clock.

## Old positions

### The penalty

`showNewer(matchId, position, signature)`: while a posted match is running, anyone can show a position of the same epoch, **signed by the poster**, with a **higher step** than what they posted. The poster loses the match and their bond at once. One signature is enough: they cannot have signed step 12 and believe the match is at step 9.

### Why the penalty alone is not enough

1. **Somebody has to show the proof in time.** The chain cannot know that a newer position exists. This costs no extra waiting, though: a post never pays anyone, it only starts a clock, and that clock is the time there is to show the proof. The page does it by itself when open. **The relay can do it too**, since it passes every message on, and anyone may send the proof. So a player whose phone died is still protected.
2. **A losing player has nothing left to lose.** If the penalty is only "you lose the match", someone about to lose can try an old position for free. Hence the **bond**: a deposit on top of the stake, given back at any normal end, paid to the other player when an old position is proven.
3. **It must never hit someone honest.** See the next two parts.

### The same step, twice

A player shoots, sees it was a miss, and posts the match with a *different* shot at that same step. The step is not higher, so this is not an old position. The other player shows the first version, signed by both: it **replaces** the posted one, provided nothing has been played on chain since. No penalty, because this is also what two devices of one player could do by accident, and undoing it already takes the gain away.

### How large a bond

If nobody is watching with probability `p`, cheating gains the pot (twice the stake) and otherwise costs the bond. A bond of 20% of the stake makes it a bad bet as long as `p` is under about 9%. With the page and the relay both watching it should be far below that.

The bond does **not** pay for gas spent because the other player was being difficult. The chain cannot tell who was at fault: the one who went silent, or the one who posted without need. So each pays their own transactions. A hostile player can force the whole match on chain, which then costs what it costs today, and no more than the turn limit allows.

## Clocks

Off chain there is no clock both would believe, so the page keeps today's times (10 minutes a turn, 5 to answer) and then posts. After a post, the other player has 5 minutes on chain. Someone who leaves is therefore beaten after about 15 minutes, instead of 10.

**The no-show rule stays as it is.** Before anything is played, a player who is there posts the starting position. Its clock never ends before 10 minutes after the agreed time, and the win still has to be taken in person within the next 10.

**One new end is needed.** Until someone posts, the chain knows nothing and its clock must not run, or a match being played happily off chain could be "timed out". So if nobody has posted or closed 24 hours after the start, anyone can end the match and both stakes and bonds go back.

## One player, two devices

Both devices hold the same key. Today the chain keeps the first of two moves and drops the other. In a channel, two signatures for one step would be a problem, so:

- the relay keeps one list of steps per match, and a device **reserves the next step there before it signs**. The second device is refused, and shows what the first one played;
- two tabs of one browser are kept apart by a lock in the browser;
- a device only posts on chain after it has read the newest position from the relay or from the synced account data. If it can reach neither, it asks first: "Did you play this match on another device since?"

The last rule matters most: it is the one honest way to post an old position, and so the one way to be punished by mistake.

## The relay

A small worker with one live connection per player and a list of messages per match (a Durable Object on Cloudflare, like the faucet's worker). waxdb does not fit this part: only the owner of a record can read it, and it takes one write a second.

It is not trusted. It cannot forge a move, and it learns nothing the chain does not publish today, because the proofs hide the rooms. It can go down, or refuse to pass messages on: the match then continues on chain.

**A LAN box** has no relay to begin with, and today's way of playing stays. The channel is chosen when a match is created.

## The contracts

- **Duel has no room:** 23,778 of 24,576 bytes. It becomes a router behind the same proxy address, with today's functions in one part and the channel in another (`@rocketh/router`, already a dependency). The alternative, one contract calling another, is worse: both parts need the same storage.
- New storage goes in a slot of its own, as `ScheduledMatches` does. `getMatch` and matches already on chain do not change.
- The generic part (positions, epochs, posting, the penalty, the bond) knows nothing of the duel, and belongs in template-zk-game. The game supplies how to hash and load its state.

## What has to be tested

Every way to cheat below, first against the TypeScript protocol with a simulated opponent, then against the contract:

- posting an old position: when it is the poster's move, when it is the other's, and with a question pending;
- a different action at the same step, after having seen the answer;
- refusing to sign, at every step, including the last one;
- signatures of another match, epoch, chain or contract;
- withdrawing the delegation in the middle of a match;
- showing "newer" positions against an honest poster: every message lost, one at a time, must never lead to a penalty;
- both devices of one player acting at once, with the relay up and with it down;
- a time-out claimed while the match goes on off chain.

## The order to build it

1. **The protocol in TypeScript**, with no network and no chain: two players, a lossy link, a cheater, and a model of the contract. It can be thrown away if the playtest changes the rules.
2. **The contract**: the split, then post, show newer, replace, resume, close.
3. **The relay**, with step reservation and the watching.
4. **The page**: it should look the same as today, with "Playing on chain" shown only after a post.

## Decided by Ronan (2026-12-29)

1. **The bond is 20% of the stake.** Matches without a stake have no bond, and nothing to win by cheating.
2. **Someone who leaves in the middle of a match is beaten after 15 minutes**, not 10.
3. **Etherplay pays the gas** when the relay shows the proof for a player who is offline.
4. No separate test on a phone first.
