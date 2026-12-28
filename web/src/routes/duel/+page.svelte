<script lang="ts">
	import DefaultHead from '../../lib/metadata/DefaultHead.svelte';
	import {Button} from '#lib/shadcn/ui/button/index.js';
	import {Spinner} from '#lib/shadcn/ui/spinner/index.js';
	import {getAppContext} from '#lib';
	import {formatEther, parseEther} from 'viem';
	import Ship from './Ship.svelte';
	import ActivityStatus from './ActivityStatus.svelte';
	import HowToPlay from './HowToPlay.svelte';
	import {PUBLIC_GUEST_FAUCET_API} from '#lib/kit/env.js';
	import {resolveURLForThisPage} from '#lib/core/env/same-host.js';
	import {onMount} from 'svelte';
	import {createGuest} from './lib/guest';
	import {inviteLink, invitedMatch, shareInvite} from './lib/invite';
	import {activityLine, isBusy} from './lib/activity';
	import {createDuelGame, type MatchSummary} from './lib/game';
	import Hud from './Hud.svelte';
	import RoomPanel from './RoomPanel.svelte';
	import {roomActions, type RoomActionId} from './lib/actions';
	import {forcedStep, latestNews} from './lib/news';
	import {
		ROOM_NAMES,
		actionsFor,
		isMyMove,
		pickModeFor,
		queryOf,
		resultLine,
		roleIn,
		seatOf,
		shipView,
		statusLine,
		turnLine,
		type Intent,
	} from './lib/view';
	import {describe, sightingOf} from './lib/history';

	const context = getAppContext();
	const faucetApi = resolveURLForThisPage(PUBLIC_GUEST_FAUCET_API);
	// guests play for nothing: no wallet, no stake, no money on the page
	const guest = faucetApi ? createGuest({deps: context, faucetApi}) : undefined;
	const game = createDuelGame(
		guest ? {...context, balanceCheck: guest.balanceCheck} : context,
		{prepare: guest?.ensure},
	);
	const {view, activity, history, ending} = game;

	let now = $state(Math.floor(Date.now() / 1000));
	$effect(() => {
		const timer = setInterval(
			() => (now = Math.floor(Date.now() / 1000)),
			1000,
		);
		return () => clearInterval(timer);
	});

	/** the room looked at: where to start, or what to act on */
	let pickedRoom = $state<number | undefined>(undefined);
	let intent = $state<Intent | undefined>(undefined);
	let stake = $state('0.01');
	let selectedId = $state<bigint | undefined>(undefined);
	let shared = $state<'shared' | 'copied' | 'failed' | undefined>(undefined);
	onMount(() => (selectedId = invitedMatch(location.search)));
	let backup = $state('');

	let status = $derived(activityLine($activity));
	let player = $derived($view.step === 'Loaded' ? $view.player : undefined);
	let matches = $derived($view.step === 'Loaded' ? $view.matches : []);
	let selected = $derived(matches.find((m) => m.id === selectedId));
	// guests meet by a link: a stranger's open match may have nobody behind it
	let listed = $derived(
		guest ? matches.filter((m) => seatOf(m, player) !== undefined) : matches,
	);
	$effect(() => game.watch(selectedId));
	let busy = $derived(isBusy($activity));
	let role = $derived(selected ? roleIn(selected, player, now) : undefined);
	let me = $derived(selected ? game.mySecret(selected, player) : undefined);
	let myRoom = $derived(me?.room);
	let can = $derived(
		selected && role ? actionsFor(selected, role, me) : undefined,
	);
	let mode = $derived(
		selected && role
			? selected.status === 'Open' && role.canJoin
				? 'start'
				: busy
					? 'none'
					: pickModeFor(selected, role, intent, me)
			: 'start',
	);
	let sighting = $derived(sightingOf($history, role?.seat));
	// in a match, one's own room unless another is looked at
	let looked = $derived(pickedRoom ?? me?.room);
	let rooms = $derived(
		shipView({
			match: selected,
			me: selected ? me : undefined,
			mode,
			query: selected && role ? queryOf(selected, role) : undefined,
			seen: sighting.room,
			movesSince: sighting.movesSince,
			near: sighting.near,
			selected: looked,
		}),
	);
	let actions = $derived(
		selected && role?.myTurn && can && me && looked && mode === 'none'
			? roomActions({match: selected, can, me, room: looked})
			: [],
	);
	let news = $derived(latestNews($history, role?.seat));
	let headline = $derived(
		selected && role ? statusLine(selected, role, mode) : '',
	);

	// What leaves no choice is done for a guest, once: nothing here can open a
	// wallet. When it fails the button is still there.
	let forced = $derived(
		selected && role ? forcedStep(selected, role, me) : undefined,
	);
	let tried = '';
	$effect(() => {
		if (!guest || busy || !forced || forced.key === tried) return;
		tried = forced.key;
		doForced();
	});
	function doForced() {
		if (!selected || !forced) return;
		if (forced.kind === 'answer') game.answer(selected);
		else game.fireCharge(selected);
	}

	async function pick(room: number) {
		const choosing = rooms.find((r) => r.room === room)?.pickable;
		if (!selected || mode === 'start' || mode === 'none' || !choosing) {
			pickedRoom = room;
			return;
		}
		intent = undefined;
		pickedRoom = undefined;
		await game.pick(selected, mode, room);
	}

	async function act(id: RoomActionId) {
		if (!selected || !looked) return;
		if (id === 'setTrap' && can?.setTrapReplaces) {
			intent = 'replace';
			return;
		}
		const room = looked;
		pickedRoom = undefined;
		switch (id) {
			case 'move':
			case 'shoot':
			case 'detonate':
			case 'remoteCharge':
				return game[id](selected, room);
			default:
				return game[id](selected);
		}
	}

	function open(id: bigint | undefined) {
		selectedId = id;
		pickedRoom = undefined;
		intent = undefined;
	}

	function label(m: MatchSummary) {
		const head = `#${m.id} · ${m.status}`;
		return guest ? head : `${head} · ${formatEther(m.stake)} ETH`;
	}

	async function join(m: MatchSummary) {
		if (!pickedRoom) return;
		await game.join(m, pickedRoom);
		pickedRoom = undefined;
	}

	async function create() {
		if (!pickedRoom) return;
		const id = await game.create(
			pickedRoom,
			guest ? 0n : parseEther(stake || '0'),
		);
		if (guest && id !== undefined) open(id);
	}
</script>

<DefaultHead
	title={role && isMyMove(role) ? '● Your move' : 'Duel in the Dark'}
/>

{#snippet hide(action: () => void, price: string)}
	<Button
		size="lg"
		class="h-12 text-base"
		disabled={busy || !pickedRoom}
		onclick={action}
	>
		{pickedRoom
			? `Hide in the ${ROOM_NAMES[pickedRoom as keyof typeof ROOM_NAMES]}${price}`
			: 'Tap a room to hide in'}
	</Button>
{/snippet}

<section
	class="mx-auto grid max-w-5xl gap-3 p-3 md:grid-cols-[3fr_2fr] md:gap-x-8"
>
	<!-- stays in sight: it says what to do, and that an action is under way -->
	<header
		class="sticky top-(--navbar-height) z-10 -mx-3 flex flex-col gap-2 bg-background px-3 pb-1 md:col-span-2"
	>
		<h1 class="sr-only">Duel in the Dark</h1>
		{#if selected && role}
			{#if role.seat !== undefined && selected.status !== 'Open'}
				<Hud
					{role}
					points={role.myTurn ? selected.board.ap : 0}
					turn={turnLine(selected, role)}
				/>
			{/if}
			<div
				class="flex min-h-18 flex-col items-center justify-center rounded-lg px-3 py-2 text-center {isMyMove(
					role,
				)
					? 'bg-sky-950'
					: 'bg-zinc-900'}"
			>
				<p class="text-xl leading-tight font-bold" data-testid="status">
					{headline}
				</p>
				{#if status}
					<ActivityStatus line={status} />
				{:else if selected.status === 'Finished'}
					<p>{resultLine(selected, role, $ending)}</p>
				{:else if news && !role.mustAnswer}
					<p
						data-testid="news"
						class={{
							good: 'font-semibold text-emerald-300',
							bad: 'font-semibold text-red-400',
							plain: 'text-zinc-300',
						}[news.tone]}
					>
						{news.text}
					</p>
				{/if}
			</div>
		{:else}
			<p class="text-center text-xl font-bold">
				Hide. Find them. Hit them twice.
			</p>
			{#if status && !($activity.step !== 'idle' && $activity.action === 'Withdraw')}
				<div class="flex justify-center"><ActivityStatus line={status} /></div>
			{/if}
		{/if}
	</header>

	<div class="flex flex-col gap-1">
		<Ship {rooms} from={looked} onpick={pick} />
	</div>

	<div class="flex flex-col gap-3">
		{#if selectedId !== undefined && !selected && $view.step !== 'Loaded'}
			<p class="flex items-center gap-2"><Spinner /> Opening the match…</p>
		{:else}
			{#if looked && mode !== 'reveal' && mode !== 'flee' && mode !== 'replace' && selected?.status !== 'Finished' && !role?.canCancel}
				<RoomPanel
					room={looked}
					mine={looked === me?.room}
					{actions}
					{busy}
					onact={act}
				/>
			{/if}

			{#if selected && role}
				{#if role.canJoin}
					{@render hide(
						() => join(selected),
						guest ? '' : ` (${formatEther(selected.stake)} ETH)`,
					)}
				{:else if role.canCancel}
					{@const link = inviteLink(location, selected.id)}
					<Button
						size="lg"
						class="h-12 text-base"
						onclick={async () => (shared = await shareInvite(link, navigator))}
						>{shared === 'copied' ? 'Link copied' : 'Share the link'}</Button
					>
					<p
						class="text-center font-mono text-xs break-all select-all"
						data-testid="invite"
					>
						{link}
					</p>
					<Button
						variant="ghost"
						disabled={busy}
						onclick={() => game.cancel(selected)}
						>{guest ? 'Cancel' : 'Cancel and refund'}</Button
					>
				{/if}
				{#if role.myTurn}
					<Button
						variant="outline"
						disabled={busy}
						onclick={() => game.endTurn(selected)}>End turn</Button
					>
				{/if}
				{#if forced && !busy}
					<Button size="lg" class="h-12 text-base" onclick={doForced}
						>Continue</Button
					>
				{/if}
				{#if role.timedOut}
					<Button disabled={busy} onclick={() => game.claimTimeout(selected)}
						>End the match</Button
					>
				{/if}
				{#if selected.status === 'Finished' || selected.status === 'Cancelled'}
					<Button
						size="lg"
						class="h-12 text-base"
						onclick={() => open(undefined)}>New match</Button
					>
				{/if}
				{#if role.seat !== undefined && selected.status === 'Active' && !me}
					<p class="text-sm text-red-400">
						This browser does not hold your place in this match.
					</p>
				{/if}
				{#if $history.length > 0}
					<details class="rounded-lg border p-3 text-sm">
						<summary class="cursor-pointer font-medium">What happened</summary>
						<ol class="mt-2 flex flex-col gap-1" data-testid="history">
							{#each $history as entry, i (i)}
								<li>{describe(entry, role.seat)}</li>
							{/each}
						</ol>
					</details>
				{/if}
			{:else}
				{#if selectedId !== undefined}
					<p>That match is over. Start a new one:</p>
				{/if}
				{#if !guest}
					<label class="flex items-center gap-3">
						Stake (ETH)
						<input
							class="w-28 rounded border px-2 py-1 text-base"
							bind:value={stake}
						/>
					</label>
				{/if}
				{@render hide(create, '')}
				{#if listed.length > 0}
					<div class="flex flex-col gap-2">
						<h2 class="text-sm font-medium">
							{guest ? 'Your matches' : 'Matches'}
						</h2>
						{#each listed as m (m.id)}
							{@const r = roleIn(m, player, now)}
							<button
								class="rounded border px-3 py-2 text-left hover:bg-accent"
								onclick={() => open(m.id)}
							>
								{label(m)}
								{#if r.seat !== undefined && !guest}
									· yours{/if}
								{#if isMyMove(r)}
									· <strong>your move</strong>{/if}
							</button>
						{/each}
					</div>
				{/if}
			{/if}
		{/if}
		<HowToPlay />
	</div>

	{#if $view.step === 'Loaded' && $view.balance > 0n}
		<div class="flex items-center gap-3 rounded-lg border p-3 md:col-span-2">
			<p>Winnings and refunds: {formatEther($view.balance)} ETH</p>
			<Button disabled={busy} onclick={() => game.withdraw()}>Withdraw</Button>
			{#if $activity.step !== 'idle' && $activity.action === 'Withdraw'}
				<ActivityStatus line={status} />
			{/if}
		</div>
	{/if}

	<details class="text-sm text-muted-foreground md:col-span-2">
		<summary class="cursor-pointer">Backup, and other matches</summary>
		<div class="mt-2 flex flex-col gap-2">
			<p>
				Your place in a match is kept in this browser only. Copy it to go on
				from another one.
			</p>
			<textarea
				class="h-20 w-full rounded border p-2 font-mono text-base md:text-xs"
				aria-label="Backup"
				bind:value={backup}></textarea>
			<div class="flex flex-wrap gap-2">
				<Button
					variant="outline"
					onclick={async () => (backup = await game.exportSecrets())}
					>Show backup</Button
				>
				<Button variant="outline" onclick={() => game.importSecrets(backup)}
					>Restore</Button
				>
				{#if selected}
					<Button variant="outline" onclick={() => open(undefined)}
						>Leave match #{selected.id}</Button
					>
				{/if}
			</div>
		</div>
	</details>
</section>

<!-- A guest is told what happens beside the button they pressed; the app's
     transaction notices would only cover the actions on a phone. -->
<svelte:head>
	{#if guest}
		<style>
			[data-sonner-toaster],
			[data-testid='sending-notice'] {
				display: none;
			}
		</style>
	{/if}
</svelte:head>
