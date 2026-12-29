<script lang="ts">
	import {Button} from '#lib/shadcn/ui/button/index.js';

	let {
		link,
		brief = false,
	}: {
		/** only the link, where there is no place in a match to speak of */
		brief?: boolean;
		/** the link that opens this player elsewhere; none where a wallet does that */
		link?: () => string | undefined;
	} = $props();

	let open = $state(false);
	let copied = $state(false);
	let shown = $state<string | undefined>(undefined);

	async function copy() {
		const text = link?.();
		if (!text) return;
		try {
			await navigator.clipboard.writeText(text);
			copied = true;
		} catch {
			shown = text;
		}
	}
</script>

{#if !link}
	<p class="rounded-lg border p-3 text-sm">
		<strong>Come back with this same browser.</strong>
		<span class="text-muted-foreground"
			>Your place in the match is kept here only. You can close the page.</span
		>
	</p>
{:else}
	<div class="flex flex-col gap-2 rounded-lg border p-3 text-sm">
		{#if !brief}
			<p>
				<strong>You can close the page.</strong>
				<span class="text-muted-foreground"
					>Come back with this same browser, or continue on another device.</span
				>
			</p>
		{/if}
		{#if !open}
			<Button variant="outline" onclick={() => (open = true)}
				>Continue on another device</Button
			>
		{:else}
			<div
				class="flex flex-col gap-2 rounded-lg border border-amber-500 bg-amber-950 p-3 text-amber-100"
				data-testid="private-link"
			>
				<p>
					<strong>This link is for you only.</strong> Whoever has it can play as you.
					Do not send it to the other player.
				</p>
				<Button
					variant="outline"
					class="border-amber-500 text-foreground"
					onclick={copy}
					>{copied
						? 'Copied. Open it over there'
						: 'Copy my private link'}</Button
				>
				{#if shown}
					<p class="font-mono text-xs break-all select-all">{shown}</p>
				{/if}
			</div>
		{/if}
	</div>
{/if}
