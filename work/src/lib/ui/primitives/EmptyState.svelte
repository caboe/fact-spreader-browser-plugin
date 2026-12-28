<script lang="ts">
	import type { Snippet } from 'svelte'
	let { title, children }: { title: string; children?: Snippet } = $props()
</script>

<div class="fs-card" style="text-align:center">
	<h2 style="font-size: 24px">{title}</h2>
	{@render children?.()}
</div>
