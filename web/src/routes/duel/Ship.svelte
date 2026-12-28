<script lang="ts">
	import Crosshair from '@lucide/svelte/icons/crosshair';
	import Eye from '@lucide/svelte/icons/eye';
	import Footprints from '@lucide/svelte/icons/footprints';
	import {
		CORRIDORS,
		DECKS,
		ROOM_AT,
		ROOM_SIZE,
		VIEWBOX,
		corridorPoints,
	} from './lib/ship';
	import type {RoomView, RoomKind} from './lib/view';

	let {
		rooms,
		from,
		onpick,
	}: {
		rooms: RoomView[];
		/** the room whose corridors stand out */
		from: number | undefined;
		onpick: (room: number) => void;
	} = $props();

	const PICK = 'fill-emerald-900 stroke-emerald-400';
	const LOOK: Record<RoomKind, string> = {
		mine: 'fill-fuchsia-500 stroke-fuchsia-200',
		move: PICK,
		shoot: PICK,
		start: 'fill-zinc-800 stroke-zinc-400',
		detonate: PICK,
		charge: PICK,
		replace: PICK,
		reveal: PICK,
		flee: PICK,
		revealed: 'fill-amber-400 stroke-amber-100',
		shotAt: 'fill-red-700 stroke-red-300',
		seen: 'fill-amber-400 stroke-amber-100',
		seenBefore: 'fill-amber-950 stroke-amber-400',
		near: 'fill-amber-950 stroke-amber-400',
		trap: 'fill-violet-950 stroke-violet-400',
		charged: 'fill-violet-950 stroke-violet-400',
		sealed: 'fill-cyan-950 stroke-cyan-500',
		idle: 'fill-zinc-800 stroke-zinc-600',
	};
	const BRIGHT: RoomKind[] = ['mine', 'revealed', 'seen'];
	const {width, height} = ROOM_SIZE;
</script>

<svg
	xmlns="http://www.w3.org/2000/svg"
	viewBox={VIEWBOX}
	class="w-full select-none"
	aria-label="The ship"
>
	{#each DECKS as deck (deck.name)}
		<rect
			x="1"
			y={deck.y}
			width="358"
			height={deck.height}
			rx="12"
			class="fill-zinc-950 stroke-zinc-800"
		/>
		<text
			x="68"
			y={deck.y + deck.height - 6}
			class="fill-zinc-500"
			font-size="8">{deck.name}</text
		>
	{/each}
	{#each CORRIDORS as c (c.rooms.join())}
		<polyline
			points={corridorPoints(c)}
			fill="none"
			stroke-width="9"
			stroke-linejoin="round"
			class={from !== undefined && c.rooms.some((r) => r === from)
				? 'stroke-zinc-200'
				: 'stroke-zinc-700'}
		/>
	{/each}
	{#each rooms as r (r.room)}
		{@const [cx, cy] = ROOM_AT[r.room]}
		{@const ink = BRIGHT.includes(r.kind)
			? 'fill-black stroke-none'
			: 'fill-white stroke-none'}
		<g
			role="button"
			tabindex="0"
			aria-label={[r.name, ...r.marks].join(', ')}
			aria-pressed={r.selected}
			data-room={r.room}
			data-kind={r.kind}
			class="cursor-pointer outline-none [&:focus-visible>rect]:stroke-white"
			onclick={() => onpick(r.room)}
			onkeydown={(e) => e.key === 'Enter' && onpick(r.room)}
		>
			<rect
				x={cx - width / 2}
				y={cy - height / 2}
				{width}
				{height}
				rx="8"
				class="{LOOK[r.kind]} {r.selected ? 'stroke-white' : ''}"
				stroke-width={r.selected ? 4 : 2}
			/>
			<text
				x={cx}
				y={cy + 3}
				text-anchor="middle"
				class="font-semibold {ink}"
				font-size={r.name.length > 12 ? 10.5 : 13}
				textLength={r.name.length > 12 ? 98 : undefined}
				lengthAdjust="spacingAndGlyphs">{r.name}</text
			>
			{#if r.marks.length}
				<text
					x={cx}
					y={cy + 20}
					text-anchor="middle"
					class="font-bold {ink}"
					font-size="10"
					textLength={r.marks.join(' · ').length > 16 ? 98 : undefined}
					lengthAdjust="spacingAndGlyphs">{r.marks.join(' · ')}</text
				>
			{/if}
			<g class={BRIGHT.includes(r.kind) ? 'text-black' : ''}>
				{#if r.canMove}
					<Footprints
						x={cx - 49}
						y={cy - 26}
						size={14}
						class={BRIGHT.includes(r.kind) ? '' : 'text-emerald-300'}
					/>
				{/if}
				{#if r.canShoot}
					<Crosshair
						x={cx - 7}
						y={cy - 26}
						size={14}
						class={BRIGHT.includes(r.kind) ? '' : 'text-red-400'}
					/>
				{/if}
				{#if r.seesMe}
					<Eye
						x={cx + 35}
						y={cy - 26}
						size={14}
						class={BRIGHT.includes(r.kind) ? '' : 'text-amber-300'}
					/>
				{/if}
			</g>
		</g>
	{/each}
</svg>
<p
	class="flex justify-center gap-4 text-xs text-muted-foreground"
	data-testid="legend"
>
	<span class="flex items-center gap-1"
		><Footprints size={14} class="text-emerald-300" /> you can go</span
	>
	<span class="flex items-center gap-1"
		><Crosshair size={14} class="text-red-400" /> you can shoot</span
	>
	<span class="flex items-center gap-1"
		><Eye size={14} class="text-amber-300" /> can shoot you</span
	>
</p>
