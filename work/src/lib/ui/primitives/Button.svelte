<script lang="ts">
	import type { Snippet } from 'svelte'

	let {
		children,
		variant = 'primary',
		type = 'button',
		disabled = false,
		reason = '',
		onclick,
		testid,
	}: {
		children?: Snippet
		variant?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'link'
		type?: 'button' | 'submit'
		disabled?: boolean
		reason?: string
		onclick?: (event: MouseEvent) => void
		testid?: string
	} = $props()
</script>

<button
	class="fs-btn fs-btn-{variant}"
	{type}
	{disabled}
	aria-disabled={disabled ? 'true' : undefined}
	title={disabled && reason ? reason : undefined}
	data-testid={testid}
	{onclick}
>
	{@render children?.()}
</button>
