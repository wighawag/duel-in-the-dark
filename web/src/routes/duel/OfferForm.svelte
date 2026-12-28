<script lang="ts">
	import {Button} from '#lib/shadcn/ui/button/index.js';
	import {untrack} from 'svelte';
	import {
		MAX_DAYS,
		MAX_WINDOWS,
		NOTICES,
		addDays,
		defaultOffer,
		slotsOf,
		windowLine,
		windowOf,
		zoneName,
		type Window,
	} from './lib/schedule';

	let {
		now,
		busy,
		onoffer,
	}: {
		now: number;
		busy: boolean;
		onoffer: (windows: Window[], notice: number) => void;
	} = $props();

	let forms = $state([defaultOffer(new Date(untrack(() => now) * 1000))]);
	let notice = $state<number>(2 * 3600);
	let windows = $derived(forms.map(windowOf));
	let valid = $derived(windows.every((w) => w !== undefined));
	let some = $derived(
		slotsOf(
			windows.filter((w) => w !== undefined),
			notice,
			now,
		).length > 0,
	);
	const field =
		'min-w-0 rounded border border-zinc-600 bg-zinc-900 px-2 py-1.5';
</script>

<div class="flex flex-col gap-3">
	{#each forms as form, i (i)}
		<fieldset class="flex min-w-0 flex-col gap-2 rounded-lg border p-3">
			<p>Start between</p>
			<div class="flex flex-wrap items-center gap-2">
				<input
					type="time"
					class="flex-1 text-base {field}"
					aria-label="From time"
					bind:value={form.start}
				/>
				and
				<input
					type="time"
					class="flex-1 text-base {field}"
					aria-label="To time"
					bind:value={form.end}
				/>
			</div>
			<label class="flex items-center justify-between gap-2">
				On
				<input type="date" class="text-base {field}" bind:value={form.day} />
			</label>
			<div class="flex items-center justify-between gap-2">
				<label class="flex items-center gap-2">
					<input type="checkbox" class="size-5" bind:checked={form.daily} />
					Every day until
				</label>
				<input
					type="date"
					class="text-base {field}"
					aria-label="Until"
					min={form.day}
					max={addDays(form.day, MAX_DAYS - 1)}
					disabled={!form.daily}
					bind:value={form.until}
				/>
			</div>
			{#if windows[i]}
				<p class="text-sm text-sky-300">{windowLine(windows[i])}</p>
			{:else}
				<p class="text-sm text-red-400">{MAX_DAYS} days at most.</p>
			{/if}
			{#if forms.length > 1}
				<Button
					variant="ghost"
					onclick={() => (forms = forms.filter((_, j) => j !== i))}
					>Remove</Button
				>
			{/if}
		</fieldset>
	{/each}
	{#if forms.length < MAX_WINDOWS}
		<Button
			variant="outline"
			onclick={() => (forms = [...forms, defaultOffer(new Date(now * 1000))])}
			>+ Add another time</Button
		>
	{/if}
	<div class="flex flex-col gap-1 rounded-lg border p-3">
		<label class="flex items-center justify-between gap-2">
			Can cancel until
			<select class="text-base {field}" bind:value={notice}>
				{#each NOTICES as n (n.seconds)}
					<option value={n.seconds}>{n.label} before</option>
				{/each}
			</select>
		</label>
		<p class="text-xs text-muted-foreground">
			They cannot pick a time sooner than that either.
		</p>
	</div>
	<p class="text-xs text-muted-foreground">
		Your time ({zoneName()}). The other player sees theirs.
	</p>
	<Button
		size="lg"
		class="h-12 text-base"
		disabled={busy || !valid || !some}
		onclick={() =>
			onoffer(
				windows.filter((w) => w !== undefined),
				notice,
			)}>{valid && !some ? 'Offer a later time' : 'Get the link'}</Button
	>
</div>
