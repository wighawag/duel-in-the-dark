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
	import {forcedStep, latestNews, winToTake} from './lib/news';
	import OfferForm from './OfferForm.svelte';
	import TimePicker from './TimePicker.svelte';
	import PrivateLink from './PrivateLink.svelte';
	import {
		currentPhrase,
		openPrivateLink,
		otherPlayers,
		privateLink,
		switchPlayer,
		type Player,
	} from './lib/private-link';
	import {
		agreedMessage,
		countdown,
		dayLabel,
		timeLabel,
		windowLine,
		type Window,
	} from './lib/schedule';
	import {
		ROOM_NAMES,
		actionsFor,
		comeLine,
		isMyMove,
		pickModeFor,
		queryOf,
		resultLine,
		roleIn,
		seatOf,
		shipView,
		statusLine,
		turnLine,
		waitLine,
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
	let when = $state<'now' | 'later'>('now');
	let selectedId = $state<bigint | undefined>(undefined);
	let shared = $state<'shared' | 'copied' | 'failed' | undefined>(undefined);
	/** the player a private link brought, while this browser has another one */
	let arriving = $state<string | undefined>(undefined);
	let brokenLink = $state(false);
	let others = $state<Player[]>([]);
	onMount(() => {
		selectedId = invitedMatch(location.search);
		if (!guest) return;
		const opened = openPrivateLink(window);
		if (opened?.kind === 'new') return void become(opened.phrase);
		if (opened?.kind === 'other') arriving = opened.phrase;
		brokenLink = opened?.kind === 'broken';
		others = otherPlayers(localStorage);
		if (currentPhrase(localStorage))
			guest.resume().catch((error) => console.warn('guest: not back', error));
	});
	async function become(phrase: string) {
		// what this browser still has to share, while it is this player's
		await Promise.race([
			context.accountData.get()?.syncNow(),
			new Promise((resolve) => setTimeout(resolve, 3_000)),
		]).catch(() => {});
		context.connection.disconnect();
		switchPlayer(localStorage, phrase);
		location.replace(location.pathname + location.search);
	}
	const myLink = guest
		? () => {
				const phrase = currentPhrase(localStorage);
				return phrase && privateLink(location, phrase, selectedId);
			}
		: undefined;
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
	$effect(() => game.shareSecrets(matches, player));
	let busy = $derived(isBusy($activity));
	let role = $derived(selected ? roleIn(selected, player, now) : undefined);
	let me = $derived(selected ? game.mySecret(selected, player) : undefined);
	let myRoom = $derived(me?.room);
	let can = $derived(
		selected && role ? actionsFor(selected, role, me) : undefined,
	);
	let mode = $derived(
		selected && role
			? (selected.status === 'Open' && role.canJoin) || role.mustPlace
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
	// what the left of the page is about: the ship, or a time to agree on
	let choosingTime = $derived(
		selected && role
			? role.canAccept ||
					(selected.status === 'Open' && selected.schedule.windows.length > 0)
			: when === 'later',
	);
	let startsAt = $derived(selected?.schedule.startsAt ?? 0);
	let news = $derived(latestNews($history, role?.seat));
	let waiting = $derived(
		selected && role ? waitLine(selected, role, now) : undefined,
	);
	let come = $derived(selected && role ? comeLine(selected, role) : undefined);
	let headline = $derived(
		selected && role ? statusLine(selected, role, mode) : '',
	);

	// What leaves no choice is done for a guest, once: nothing here can open a
	// wallet. When it fails the button is still there.
	let forced = $derived(
		selected && role ? forcedStep(selected, role, me) : undefined,
	);
	let win = $derived(guest ? winToTake(matches, player, now) : undefined);
	let tried = '';
	$effect(() => {
		const key = win?.key ?? forced?.key;
		if (!guest || busy || !key || key === tried) return;
		tried = key;
		if (win) game.claimTimeout(win.match);
		else doForced();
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
		shared = undefined;
		pickedRoom = undefined;
		intent = undefined;
	}

	function label(m: MatchSummary) {
		const at = m.schedule.startsAt;
		const head = `#${m.id} · ${m.status === 'Agreed' ? `${dayLabel(at)}, ${timeLabel(at)}` : m.status}`;
		return guest ? head : `${head} · ${formatEther(m.stake)} ETH`;
	}

	const stakeWei = () => (guest ? 0n : parseEther(stake || '0'));

	async function offer(windows: Window[], notice: number) {
		const id = await game.offer(windows, notice, stakeWei());
		if (id !== undefined) open(id);
	}

	async function hideIn(m: MatchSummary) {
		if (!pickedRoom) return;
		await game.takePlace(m, pickedRoom);
		pickedRoom = undefined;
	}

	async function join(m: MatchSummary) {
		if (!pickedRoom) return;
		await game.join(m, pickedRoom);
		pickedRoom = undefined;
	}

	async function create() {
		if (!pickedRoom) return;
		const id = await game.create(pickedRoom, stakeWei());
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
	{#if arriving}
		<div
			class="flex flex-col gap-3 rounded-lg border border-amber-500 p-3 md:col-span-2"
			data-testid="arriving"
		>
			<p>
				<strong>This browser already has a player.</strong> The link you opened is
				for another one. Yours is kept: you can come back to it at the bottom of this
				page.
			</p>
			<Button class="h-12" onclick={() => arriving && become(arriving)}
				>Play as the one in the link</Button
			>
			<Button variant="outline" onclick={() => (arriving = undefined)}
				>Stay as I am</Button
			>
		</div>
	{:else if brokenLink}
		<p class="text-center text-red-400 md:col-span-2">
			That private link is not complete. Copy it again.
		</p>
	{/if}
	<!-- stays in sight: it says what to do, and that an action is under way -->
	<header
		class="sticky top-(--navbar-height) z-10 -mx-3 flex flex-col gap-2 bg-background px-3 pb-1 md:col-span-2"
	>
		<h1 class="sr-only">Duel in the Dark</h1>
		{#if selected && role}
			{#if role.seat !== undefined && (selected.status === 'Active' || (selected.status === 'Finished' && selected.board.turn > 0))}
				<Hud
					{role}
					points={role.myTurn ? selected.board.ap : 0}
					turn={turnLine(selected, role)}
					starts={now < startsAt ? timeLabel(startsAt) : undefined}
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
				{:else if waiting}
					<p data-testid="agreed">{waiting}</p>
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
			{#if selectedId === undefined || $view.step === 'Loaded'}
				<div class="grid grid-cols-2 overflow-hidden rounded-lg border">
					{#each [['now', 'Now'], ['later', 'Pick times']] as const as [value, text] (value)}
						<button
							class="py-2.5 {when === value ? 'bg-sky-800 font-semibold' : ''}"
							aria-pressed={when === value}
							onclick={() => (when = value)}>{text}</button
						>
					{/each}
				</div>
			{/if}
			{#if status && !($activity.step !== 'idle' && $activity.action === 'Withdraw')}
				<div class="flex justify-center"><ActivityStatus line={status} /></div>
			{/if}
		{/if}
	</header>

	<div class="flex flex-col gap-1">
		{#if !choosingTime}
			<Ship {rooms} from={looked} onpick={pick} />
		{:else if !selected}
			<OfferForm {now} {busy} onoffer={offer} />
		{:else if role?.canAccept}
			<TimePicker
				windows={selected.schedule.windows}
				notice={selected.schedule.notice}
				lateness={selected.turnDuration}
				{now}
				{busy}
				price={guest ? '' : ` (${formatEther(selected.stake)} ETH)`}
				onaccept={(slot) => game.accept(selected, slot)}
			/>
		{:else}
			<div class="flex flex-col gap-1 rounded-lg border p-3">
				<h2 class="font-semibold">Times you offer</h2>
				{#each selected.schedule.windows as w, i (i)}
					<p>{windowLine(w)}</p>
				{/each}
			</div>
		{/if}
	</div>

	<div class="flex flex-col gap-3">
		{#if selectedId !== undefined && !selected && $view.step !== 'Loaded'}
			<p class="flex items-center gap-2"><Spinner /> Opening the match…</p>
		{:else}
			{#if looked && mode !== 'reveal' && mode !== 'flee' && mode !== 'replace' && selected?.status !== 'Finished' && selected?.status !== 'Cancelled' && !choosingTime && !(selected?.status === 'Open' && role?.canCancel)}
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
				{:else if selected.status === 'Open' && role.canCancel}
					{@const link = inviteLink(location, selected.id)}
					{#if !role.expired}
						<Button
							size="lg"
							class="h-12 text-base"
							onclick={async () =>
								(shared = await shareInvite(link, navigator))}
							>{shared === 'copied' ? 'Link copied' : 'Share the link'}</Button
						>
						<p
							class="text-center font-mono text-xs break-all select-all"
							data-testid="invite"
						>
							{link}
						</p>
						{#if selected.schedule.joinBefore}
							<p class="text-center text-sm text-muted-foreground">
								It works for {countdown(selected.schedule.joinBefore - now)}.
								Keep this page open.
							</p>
						{:else}
							<PrivateLink link={myLink} />
						{/if}
					{/if}
					<Button
						variant="ghost"
						disabled={busy}
						onclick={() => game.cancel(selected)}
						>{guest ? 'Cancel' : 'Cancel and refund'}</Button
					>
				{:else if selected.status === 'Agreed' && role.placed}
					{#if role.mustPlace}
						{@render hide(() => hideIn(selected), '')}
					{/if}
					{#if !role.timedOut}
						<p class="text-sm">
							{role.placed.them
								? 'They are hidden already.'
								: 'They have not hidden yet.'}
							Once you both have, you can play, even early.
						</p>
						<p class="text-sm" data-testid="come">{come}</p>
						<Button
							variant="outline"
							onclick={async () =>
								(shared = await shareInvite(
									inviteLink(location, selected.id),
									navigator,
									agreedMessage(startsAt),
								))}
							>{shared === 'copied'
								? 'Message copied'
								: 'Tell the other player'}</Button
						>
					{/if}
					{#if role.canCancel}
						<Button
							variant="ghost"
							disabled={busy}
							onclick={() => game.cancel(selected)}
							>Cancel (until {dayLabel(startsAt - selected.schedule.notice)}
							{timeLabel(startsAt - selected.schedule.notice)})</Button
						>
					{/if}
					{#if !role.timedOut}<PrivateLink link={myLink} />{/if}
				{:else if come}
					<p class="text-sm" data-testid="come">{come}</p>
				{/if}
				{#if role.myTurn}
					<Button
						variant="outline"
						disabled={busy}
						onclick={() => game.endTurn(selected)}>End turn</Button
					>
				{/if}
				{#if role.canTakeWin && !busy}
					<Button
						size="lg"
						class="h-12 text-base"
						onclick={() => game.claimTimeout(selected)}>Take the win</Button
					>
				{/if}
				{#if forced && !busy}
					<Button size="lg" class="h-12 text-base" onclick={doForced}
						>Continue</Button
					>
				{/if}
				{#if role.canEnd}
					<Button disabled={busy} onclick={() => game.claimTimeout(selected)}
						>End the match</Button
					>
				{/if}
				{#if selected.status === 'Finished' || selected.status === 'Cancelled' || role.expired}
					<Button
						size="lg"
						class="h-12 text-base"
						onclick={() => open(undefined)}>New match</Button
					>
				{/if}
				{#if role.seat !== undefined && selected.status === 'Active' && !me}
					<p class="text-sm text-red-400">
						{context.accountDataSync.available
							? 'Looking for your room… If it does not come, open this match where you played last.'
							: 'This browser does not hold your place in this match.'}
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
				{#if when === 'now'}{@render hide(create, '')}{/if}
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
		<summary class="cursor-pointer"
			>{guest
				? 'Another device, backup, and other matches'
				: 'Backup, and other matches'}</summary
		>
		<div class="mt-2 flex flex-col gap-2">
			{#if myLink && player}<PrivateLink link={myLink} brief />{/if}
			{#each others as other (other.phrase)}
				<Button variant="outline" onclick={() => become(other.phrase)}
					>Go back to your other player ({other.name})</Button
				>
			{/each}
			<p>
				{guest
					? 'Your rooms, as text, in case nothing else works:'
					: 'Your place in a match is kept in this browser only. Copy it to go on from another one.'}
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
