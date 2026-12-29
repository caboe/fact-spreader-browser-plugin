<script lang="ts">
	import Button from '../primitives/Button.svelte'
	import Dialog from '../primitives/Dialog.svelte'
	import type { PendingCapture } from '../../model/types'
	import { t } from '../i18n'

	let {
		pending,
		onaccept,
		ondiscard,
		onappend,
	}: {
		pending: PendingCapture
		onaccept: () => void
		ondiscard: () => void
		onappend?: () => void
	} = $props()
</script>

<Dialog open={true} title={t('conflict.pendingTitle')} testid="pending-dialog" onclose={ondiscard}>
	<p class="fs-muted">{t('conflict.pendingBody')}</p>
	{#if pending.text?.trim()}
		<p class="fs-muted" data-testid="pending-preview">
			{t('selection.preview', { text: pending.text.trim().slice(0, 120) })}
		</p>
	{:else if pending.kind === 'image'}
		<p class="fs-muted" data-testid="pending-preview">
			{t('selection.imagesCount', { count: 1 })}
		</p>
	{/if}
	<div class="fs-conflict-actions">
		<Button variant="danger" testid="pending-replace" onclick={onaccept}
			>{t('conflict.replace')}</Button
		>
		{#if onappend}<Button variant="secondary" testid="pending-append" onclick={onappend}
				>{t('conflict.append')}</Button
			>{/if}
		<Button variant="secondary" testid="pending-keep" onclick={ondiscard}
			>{t('conflict.keep')}</Button
		>
	</div>
</Dialog>

<style>
	.fs-conflict-actions {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
	}
</style>
