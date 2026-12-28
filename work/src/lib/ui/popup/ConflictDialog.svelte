<script lang="ts">
	import Button from '../primitives/Button.svelte'
	import type { PendingCapture } from '../../model/types'
	import { t } from '../i18n'

	let { pending, onaccept, ondiscard, onappend }: {
		pending: PendingCapture
		onaccept: () => void
		ondiscard: () => void
		onappend?: () => void
	} = $props()
</script>

<dialog open class="fs-card fs-conflict" aria-label={t('conflict.pendingTitle')} data-testid="pending-dialog">
	<h2>{t('conflict.pendingTitle')}</h2>
	<p class="fs-muted">{t('conflict.pendingBody')}</p>
	<div class="fs-conflict-actions">
		<Button variant="danger" testid="pending-replace" onclick={onaccept}>{t('conflict.replace')}</Button>
		{#if onappend}<Button variant="secondary" testid="pending-append" onclick={onappend}>{t('conflict.append')}</Button>{/if}
		<Button variant="secondary" testid="pending-keep" onclick={ondiscard}>{t('conflict.keep')}</Button>
	</div>
</dialog>

<style>
	.fs-conflict {
		border-color: var(--border-strong);
	}
	.fs-conflict-actions {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
	}
</style>