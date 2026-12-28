<script lang="ts">
	import Heart from '@lucide/svelte/icons/heart';
	import {LIVES, clock, type MatchRole} from './lib/view';

	let {
		role,
		points,
		turn,
		starts,
	}: {
		role: MatchRole;
		points: number;
		turn: string;
		/** when the clock starts, while it has not */
		starts?: string;
	} = $props();
</script>

{#snippet lives(who: string, hits: number)}
	<div
		class="flex items-center gap-1.5"
		aria-label="{who}: {LIVES - hits} of {LIVES} lives"
		role="img"
	>
		<span class="text-sm font-semibold">{who}</span>
		{#each {length: LIVES}, i (i)}
			<Heart
				size={22}
				class={i < LIVES - hits ? 'fill-red-500 text-red-500' : 'text-zinc-600'}
			/>
		{/each}
	</div>
{/snippet}

<div class="flex items-center justify-between">
	{@render lives('You', role.myHits)}
	<div class="text-center text-xs text-muted-foreground" data-testid="turn">
		{#if points > 0}
			<div
				class="flex justify-center gap-1 pb-0.5"
				role="img"
				aria-label="{points} action points"
			>
				{#each {length: points}, i (i)}
					<span class="size-3 rounded-full bg-sky-400"></span>
				{/each}
			</div>
		{/if}
		{turn
			? `${turn} · ${starts ? `clock starts ${starts}` : clock(role.secondsLeft)}`
			: ''}
	</div>
	{@render lives('Them', role.theirHits)}
</div>
