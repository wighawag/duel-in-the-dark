<script lang="ts">
	import {Button} from '#lib/shadcn/ui/button/index.js';
	import {
		byDay,
		dayLabel,
		slotsOf,
		timeLabel,
		zoneName,
		type Slot,
		type Window,
	} from './lib/schedule';

	let {
		windows,
		notice,
		lateness,
		now,
		busy,
		price,
		onaccept,
	}: {
		windows: readonly Window[];
		notice: number;
		/** how long after the time a player may still come, in seconds */
		lateness: number;
		now: number;
		busy: boolean;
		price: string;
		onaccept: (slot: Slot) => void;
	} = $props();

	let slots = $derived(slotsOf(windows, notice, now));
	let days = $derived(byDay(slots));
	let at = $state<number | undefined>(undefined);
	let picked = $derived(slots.find((s) => s.at === at));
</script>

<div class="flex flex-col gap-3">
	<p class="text-center text-sm text-muted-foreground">
		Your time ({zoneName()})
	</p>
	{#each days as d (d.day)}
		<div class="flex flex-col gap-2 rounded-lg border p-3">
			<h2 class="font-semibold">{d.day}</h2>
			<!-- "09:00 PM" is too wide for four on a small phone -->
			<div
				class="grid gap-2 {timeLabel(d.slots[0].at).length > 5
					? 'grid-cols-3'
					: 'grid-cols-4'}"
			>
				{#each d.slots as s (s.at)}
					<button
						class="rounded py-2 text-center {s.at === at
							? 'bg-sky-700 font-bold'
							: 'bg-zinc-800 hover:bg-zinc-700'}"
						aria-pressed={s.at === at}
						aria-label="{d.day} {timeLabel(s.at)}"
						onclick={() => (at = s.at)}>{timeLabel(s.at)}</button
					>
				{/each}
			</div>
		</div>
	{:else}
		<p class="text-center">
			No time is left. Ask the other player for a new link.
		</p>
	{/each}
	{#if days.length}
		<div class="sticky bottom-0 flex flex-col gap-2 bg-background py-2">
			{#if picked}
				<p class="text-sm">
					You can cancel until {dayLabel(picked.at - notice)}
					{timeLabel(picked.at - notice)}. After that,
					<strong
						>if only one of you is here by {timeLabel(picked.at + lateness)},
						that one wins</strong
					>. If nobody is, nobody wins.
				</p>
			{/if}
			<Button
				size="lg"
				class="h-12 text-base"
				disabled={busy || !picked}
				onclick={() => picked && onaccept(picked)}
				>{picked
					? `Play ${dayLabel(picked.at)} at ${timeLabel(picked.at)}${price}`
					: 'Pick a time'}</Button
			>
		</div>
	{/if}
</div>
