<script lang="ts">
	import type {ConnectionFlowState} from '#lib/core/connection/connection-flow-state.js';

	// A step of connecting that a guest is not told about: see ./app.ts.
	let {}: {flow: ConnectionFlowState; open: boolean} = $props();
</script>
