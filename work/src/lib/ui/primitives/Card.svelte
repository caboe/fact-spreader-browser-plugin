<script lang="ts">
	import type { Snippet } from 'svelte'
	let { children, selected = false }: { children?: Snippet; selected?: boolean } = $props()
</script>

<section
	class="fs-card"
	style={selected ? 'border-color: var(--focus); background: var(--surface-selected)' : undefined}
>
	{@render children?.()}
</section>
