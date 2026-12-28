import {expect} from 'earl';
import {describe, it, before, after} from 'node:test';
import {network} from 'hardhat';
import {parseEther} from 'viem';
import {createZK, type ZK} from 'duel-in-the-dark-circuits';
import {circuits} from 'duel-in-the-dark-circuits/circuits';
import {
	createDuel,
	PHASE,
	type Duel,
	type DuelSecret,
	type DuelState,
} from 'duel-in-the-dark-circuits/duel';
import {setupFixtures} from './utils/index.js';

// Two players who agree on a time: the offer, its acceptance, the places taken
// in any order, the clock that waits, and every way it can come to nothing.

const {provider, networkHelpers} = await network.create();
const {deployAll} = setupFixtures(provider);
const {time} = networkHelpers;

const STAKE = parseEther('1');
const HOUR = 3600;
const DAY = 24 * HOUR;
const TURN = 10 * 60;
const [OPEN, ACTIVE, FINISHED, CANCELLED, AGREED] = [1, 2, 3, 4, 5];
const NO_WINNER = 255;

let zk: ZK;
let duel: Duel;
before(async () => {
	zk = await createZK();
	duel = createDuel(zk, circuits);
});
after(() => zk.destroy());

async function offered(
	windows?: (now: number) => {from: bigint; length: number; count: number}[],
	notice = 2 * HOUR,
) {
	const fixture = await networkHelpers.loadFixture(deployAll);
	const {env, Duel, unnamedAccounts} = fixture;
	const [a, b, c] = unnamedAccounts;
	const now = Number(await time.latest());
	// three hours, starting in five, for three days
	const list = windows?.(now) ?? [
		{from: BigInt(now + 5 * HOUR), length: 3 * HOUR, count: 3},
	];
	// by name, so that one helper sends and reads everything
	const loose = env as unknown as {
		execute(on: unknown, args: object): Promise<unknown>;
		read(on: unknown, args: object): Promise<any>;
	};
	const call = (
		functionName: string,
		args: readonly unknown[],
		account: `0x${string}`,
		value?: bigint,
	) => loose.execute(Duel, {functionName, args, account, value});
	const read = (functionName: string, args: readonly unknown[] = []) =>
		loose.read(Duel, {functionName, args});
	await call('offerMatch', [a, list, notice], a, STAKE);
	const id = (await read('lastMatchId')) as bigint;
	const secrets = new Map<string, DuelSecret>();
	return {
		a,
		b,
		c,
		now,
		id,
		call,
		read,
		status: async () => (await read('getMatch', [id])).state.status as number,
		match: async () => (await read('getMatch', [id])).state,
		accept: (at: number, window = 0n, by = b, value = STAKE) =>
			call('acceptMatch', [id, by, window, BigInt(at)], by, value),
		async place(who: `0x${string}`, room: number) {
			const {secret, proof} = await duel.start(room);
			await call('takePlace', [id, who, secret.commitment, proof.proof], who);
			secrets.set(who, secret);
		},
		cancel: (who: `0x${string}`) => call('cancelMatch', [id, who], who),
		claim: (who: `0x${string}`) => call('claimTimeout', [id], who),
		balance: (who: `0x${string}`) =>
			read('balanceOf', [who]) as Promise<bigint>,
		/** over, won by nobody, and each stake back */
		async drawn() {
			const s = await this.match();
			expect([s.status, s.winner]).toEqual([FINISHED, NO_WINNER]);
			expect([await this.balance(a), await this.balance(b)]).toEqual([
				STAKE,
				STAKE,
			]);
		},
		async state(): Promise<DuelState> {
			const s = await read('getState', [id]);
			return {...s, commitments: [...s.commitments], hits: [...s.hits]};
		},
		async move(who: `0x${string}`, to: number) {
			const t = await duel.move(await this.state(), secrets.get(who)!, to);
			await call('act', [id, who, t.circuit, t.next, t.proof.proof], who);
			secrets.set(who, t.secret);
		},
		async shoot(who: `0x${string}`, into: number) {
			const t = await duel.shoot(await this.state(), secrets.get(who)!, into);
			await call('act', [id, who, t.circuit, t.next, t.proof.proof], who);
		},
	};
}

describe('an agreed start time', function () {
	it('accepts any time in a window, on each of its days, and no other', async function () {
		const m = await offered();
		const first = m.now + 5 * HOUR;
		for (const bad of [
			first - 1,
			first + 3 * HOUR + 1,
			first + DAY - 1,
			first + 3 * DAY,
		])
			await expect(m.accept(bad)).toBeRejected();
		await expect(m.accept(first, 1n)).toBeRejected();
		await expect(m.accept(first, 0n, m.a)).toBeRejected();
		await expect(m.accept(first, 0n, m.b, 0n)).toBeRejected();
		await m.accept(first + 2 * DAY + 3 * HOUR);
		expect(await m.status()).toEqual(AGREED);
		const s = await m.read('getSchedule', [m.id]);
		expect(Number(s.startsAt)).toEqual(first + 2 * DAY + 3 * HOUR);
		await expect(m.accept(first, 0n, m.c)).toBeRejected();
	});

	it('takes no time closer than the notice', async function () {
		const m = await offered((now) => [
			{from: BigInt(now), length: 5 * HOUR, count: 1},
		]);
		await expect(m.accept(m.now + HOUR)).toBeRejected();
		await m.accept(m.now + 3 * HOUR);
	});

	it('starts when both have taken their place, in any order, and may be played early', async function () {
		const m = await offered();
		const at = m.now + DAY + 5 * HOUR;
		await m.accept(at);
		await m.place(m.b, 7);
		expect(await m.status()).toEqual(AGREED);
		await expect(m.place(m.b, 6)).toBeRejected();
		await expect(m.place(m.c, 6)).toBeRejected();
		await m.place(m.a, 5);
		expect(await m.status()).toEqual(ACTIVE);
		// no clock before the agreed time
		expect(Number((await m.match()).deadline)).toEqual(at + TURN);
		const {turnSeat} = await m.match();
		const [who, into] = turnSeat === 0 ? [m.a, 7] : [m.b, 5];
		await m.shoot(who, into);
		expect((await m.state()).phase).toEqual(PHASE.SHOT);
		// what is asked before it is not due before it either
		expect(Number((await m.match()).deadline)).toEqual(at + 5 * 60);
		await expect(m.claim(who)).toBeRejected();
		await expect(m.cancel(m.a)).toBeRejected();
		// after it, the usual clock
		await time.increaseTo(at + 5 * 60 + 1);
		await m.claim(who);
		expect((await m.match()).winner).toEqual(turnSeat);
	});

	it('counts from now once the agreed time has passed', async function () {
		const m = await offered();
		const at = m.now + 5 * HOUR;
		await m.accept(at);
		await m.place(m.a, 5);
		await time.increaseTo(at + 5 * 60);
		await m.place(m.b, 7);
		const now = Number(await time.latest());
		expect(Number((await m.match()).deadline)).toEqual(now + TURN);
	});

	it('is won by the one who came, who has to take the win themselves', async function () {
		const m = await offered();
		const at = m.now + 5 * HOUR;
		await m.accept(at);
		await m.place(m.b, 7);
		await time.increaseTo(at + TURN - 5);
		await expect(m.claim(m.b)).toBeRejected();
		await time.increaseTo(at + TURN + 1);
		await expect(m.place(m.a, 5)).toBeRejected();
		await expect(m.claim(m.a)).toBeRejected();
		await expect(m.claim(m.c)).toBeRejected();
		// a browser's own key is the player too
		await m.call('registerDelegate', [m.c, m.c], m.b);
		await m.claim(m.c);
		const s = await m.match();
		expect([s.status, s.winner]).toEqual([FINISHED, 1]);
		expect(await m.balance(m.b)).toEqual(2n * STAKE);
	});

	it('is won by nobody when the one in place does not take the win in time', async function () {
		for (const by of ['a', 'b', 'c'] as const) {
			const m = await offered();
			const at = m.now + 5 * HOUR;
			await m.accept(at);
			await m.place(m.b, 7);
			// the last moment it is theirs alone
			await time.setNextBlockTimestamp(at + 2 * TURN);
			await expect(m.claim(m.a)).toBeRejected();
			await time.increaseTo(at + 2 * TURN + 1);
			await m.claim(m[by]);
			await m.drawn();
		}
	});

	it('asks the same of two who hid early, until the first action', async function () {
		const early = async () => {
			const m = await offered();
			const at = m.now + 5 * HOUR;
			await m.accept(at);
			await m.place(m.b, 7);
			await m.place(m.a, 5);
			const {turnSeat} = await m.match();
			const [first, other] = turnSeat === 0 ? [m.a, m.b] : [m.b, m.a];
			return {...m, at, first, other, otherSeat: 1 - turnSeat};
		};
		const won = await early();
		await time.increaseTo(won.at + TURN - 5);
		await expect(won.claim(won.other)).toBeRejected();
		await time.increaseTo(won.at + TURN + 1);
		await expect(won.claim(won.first)).toBeRejected();
		await expect(won.claim(won.c)).toBeRejected();
		await won.claim(won.other);
		expect((await won.match()).winner).toEqual(won.otherSeat);

		const nobody = await early();
		await time.increaseTo(nobody.at + 2 * TURN + 1);
		await nobody.claim(nobody.c);
		await nobody.drawn();

		// one action, or a turn passed, and it is a match like any other
		const begun = await early();
		await begun.move(begun.first, 6);
		await time.increaseTo(begun.at + 3 * TURN);
		await begun.claim(begun.c);
		expect((await begun.match()).winner).toEqual(begun.otherSeat);

		const passed = await early();
		await passed.call('endTurn', [passed.id, passed.first], passed.first);
		await time.increaseTo(passed.at + 3 * TURN);
		await passed.claim(passed.c);
		expect((await passed.match()).winner).toEqual(1 - passed.otherSeat);
	});

	it('is won by nobody when neither came, and the stakes go back', async function () {
		const m = await offered();
		const at = m.now + 5 * HOUR;
		await m.accept(at);
		await time.increaseTo(at + TURN + 1);
		await m.claim(m.c);
		await m.drawn();
	});

	it('is cancelled by either until the notice, even with one in place', async function () {
		for (const by of ['a', 'b'] as const) {
			const m = await offered();
			await m.accept(m.now + 5 * HOUR);
			await m.place(m.a, 5);
			await expect(m.cancel(m.c)).toBeRejected();
			await m.cancel(m[by]);
			expect(await m.status()).toEqual(CANCELLED);
			expect([await m.balance(m.a), await m.balance(m.b)]).toEqual([
				STAKE,
				STAKE,
			]);
			await expect(m.place(m.b, 7)).toBeRejected();
		}
		const late = await offered();
		await late.accept(late.now + 5 * HOUR);
		await time.increaseTo(late.now + 3 * HOUR + 1);
		await expect(late.cancel(late.a)).toBeRejected();
	});

	it('lets the creator withdraw an offer, and nobody join it as a match for now', async function () {
		const m = await offered();
		expect(await m.status()).toEqual(OPEN);
		const {secret, proof} = await duel.start(7);
		await expect(
			m.call(
				'joinMatch',
				[m.id, m.b, secret.commitment, proof.proof],
				m.b,
				STAKE,
			),
		).toBeRejected();
		await expect(m.cancel(m.b)).toBeRejected();
		await m.cancel(m.a);
		expect(await m.balance(m.a)).toEqual(STAKE);
		await expect(m.accept(m.now + 5 * HOUR)).toBeRejected();
	});

	it('refuses an offer of no time, or of too many', async function () {
		const w = (now: number, over = {}) => ({
			from: BigInt(now + HOUR),
			length: HOUR,
			count: 1,
			...over,
		});
		await expect(offered(() => [])).toBeRejected();
		await expect(offered((n) => Array(6).fill(w(n)))).toBeRejected();
		await expect(offered((n) => [w(n, {count: 0})])).toBeRejected();
		await expect(offered((n) => [w(n, {from: 0n})])).toBeRejected();
	});
});

describe('a match for now', function () {
	it('can be joined until its link runs out', async function () {
		const m = await offered();
		const one = await duel.start(5);
		const two = await duel.start(7);
		const until = BigInt(Number(await time.latest()) + 1800);
		const open = async () => {
			await m.call(
				'openMatch',
				[m.a, one.secret.commitment, one.proof.proof, until],
				m.a,
			);
			return (await m.read('lastMatchId')) as bigint;
		};
		const join = (id: bigint) =>
			m.call(
				'joinMatch',
				[id, m.b, two.secret.commitment, two.proof.proof],
				m.b,
			);
		const id = await open();
		const late = await open();
		await join(id);
		const state = (await m.read('getMatch', [id])).state;
		expect(state.status).toEqual(ACTIVE);
		expect(Number(state.deadline)).toEqual(Number(await time.latest()) + TURN);
		await time.increaseTo(Number(until) + 1);
		await expect(join(late)).toBeRejected();
		// with no agreed time, anyone ends it, however late, and somebody wins
		await time.increaseTo(Number(state.deadline) + 3 * TURN);
		await m.call('claimTimeout', [id], m.c);
		expect((await m.read('getMatch', [id])).state.winner).toEqual(
			1 - state.turnSeat,
		);
	});
});
