<script lang="ts">
	import type { Snippet } from 'svelte'

	let {
		open = false,
		title,
		children,
		onclose,
		testid,
	}: {
		open?: boolean
		title: string
		children?: Snippet
		onclose?: () => void
		testid?: string
	} = $props()

	let dialog: HTMLDialogElement | undefined = $state()

	$effect(() => {
		if (!dialog) return
		if (open && !dialog.open) {
			if (!dialog.isConnected) return
			dialog.showModal()
		} else if (!open && dialog.open) {
			dialog.close()
		}
	})
</script>

<dialog
	bind:this={dialog}
	aria-label={title}
	data-testid={testid}
	oncancel={(e) => {
		e.preventDefault()
		onclose?.()
	}}
>
	<h2>{title}</h2>
	{@render children?.()}
</dialog>

<style>
	dialog {
		border: 1px solid var(--border-strong, var(--border));
		border-radius: var(--radius-panel, 10px);
		padding: 20px;
		max-width: min(520px, 90vw);
		width: max-content;
		background: var(--surface-raised, #fff);
		color: var(--text);
		box-shadow: 0 10px 30px rgba(0, 0, 0, 0.18);
	}
	dialog::backdrop {
		background: rgba(15, 23, 42, 0.32);
	}
	h2 {
		margin: 0 0 10px;
		font-size: 18px;
		line-height: 1.35;
	}
</style>
