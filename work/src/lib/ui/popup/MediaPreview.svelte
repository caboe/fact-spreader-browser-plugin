<script lang="ts">
	import Button from '../primitives/Button.svelte'
	import { t } from '../i18n'
	let { kind, src, onremove }: { kind: 'image' | 'video'; src?: string | null; onremove?: () => void } = $props()
</script>

<div class="fs-media" data-testid="popup-media-preview">
	{#if kind === 'image' && src}
		<img src={src} alt={t('media.imageAlt')} />
	{:else if kind === 'video'}
		<p class="fs-muted">{t('media.videoSelected')}</p>
	{/if}
	{#if onremove}
		<Button variant="ghost" onclick={onremove}>{t('common.remove')}</Button>
	{/if}
</div>

<style>
	.fs-media img {
		max-width: 100%;
		max-height: 180px;
		border-radius: 5px;
		border: 1px solid var(--border);
	}
</style>