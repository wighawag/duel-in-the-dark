<script lang="ts">
	import Crosshair from '@lucide/svelte/icons/crosshair';
	import Eye from '@lucide/svelte/icons/eye';
	import {roomInfo, type RoomAction, type RoomActionId} from './lib/actions';

	let {
		room,
		mine,
		actions,
		busy,
		onact,
	}: {
		room: number;
		/** the player is in it: its actions say what its effect would */
		mine: boolean;
		actions: RoomAction[];
		busy: boolean;
		onact: (id: RoomActionId) => void;
	} = $props();
	let info = $derived(roomInfo(room));
</script>

<div class="flex flex-col gap-2" data-testid="room-panel">
	{#if !mine || !actions.length}
		<div class="text-sm">
			<strong class="text-base">{info.name}</strong>
			{#if info.effect}<span class="text-muted-foreground">{info.effect}</span
				>{/if}
			<span class="flex items-center gap-1 text-muted-foreground">
				<Crosshair size={14} class="shrink-0" />
				{info.shoots.join(', ')}
			</span>
		</div>
	{/if}
	{#if actions.length}
		<div class="grid grid-cols-2 gap-2">
			{#each actions as a (a.id)}
				<button
					class="flex min-h-14 flex-col items-start justify-center rounded-lg border border-zinc-500 bg-zinc-800 px-3 py-1.5 text-left hover:bg-zinc-700 disabled:opacity-40"
					disabled={busy || !a.enabled}
					aria-label={a.label}
					onclick={() => onact(a.id)}
				>
					<span class="flex w-full items-center gap-1 font-semibold">
						{a.label}
						{#if a.reveals}<Eye
								size={14}
								class="shrink-0 text-amber-300"
								aria-label="shows where you are"
							/>{/if}
						<span class="ml-auto flex gap-0.5">
							{#each {length: a.cost}, i (i)}
								<span class="size-2.5 rounded-full bg-sky-400"></span>
							{:else}
								<span class="text-xs text-sky-300">free</span>
							{/each}
						</span>
					</span>
					<span class="text-xs text-zinc-300">{a.hint}</span>
				</button>
			{/each}
		</div>
		{#if actions.some((a) => a.reveals)}
			<p class="flex items-center gap-1 text-xs text-muted-foreground">
				<Eye size={14} class="text-amber-300" /> shows them where you are
			</p>
		{/if}
	{/if}
</div>
