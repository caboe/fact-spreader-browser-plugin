<script lang="ts">
	import type { Snippet } from 'svelte'
	let { open = false, title, children, onclose }: {
		open?: boolean
		title: string
		children?: Snippet
		onclose?: () => void
	} = $props()

	let dialog: HTMLDialogElement | undefined = $state()

	$effect(() => {
		if (!dialog) return
		if (open && !dialog.open) dialog.showModal()
		if (!open && dialog.open) dialog.close()
	})
</script>

<dialog
	bind:this={dialog}
	aria-label={title}
	onclose={() => onclose?.()}
	style="border:1px solid var(--border);border-radius:var(--radius-panel);padding:20px;max-width:min(560px, 90vw);background:var(--surface-raised);color:var(--text)"
>
	<h2 style="margin-top:0;font-size:24px">{title}</h2>
	{@render children?.()}
</dialog>
