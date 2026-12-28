<script lang="ts">
	import Button from '../primitives/Button.svelte'
	import { t } from '../i18n'

	let {
		kind,
		src,
		srcs,
		dimmed = false,
		onremove,
	}: {
		kind: 'image' | 'video'
		src?: string | null
		srcs?: string[]
		dimmed?: boolean
		onremove?: () => void
	} = $props()

	const allSrcs = $derived(srcs ?? (src ? [src] : []))
</script>

<div class={dimmed ? 'fs-media dimmed' : 'fs-media'} data-testid="popup-media-preview">
	{#if kind === 'image' && allSrcs.length > 0}
		<div class="fs-media-grid">
			{#each allSrcs as item, i (i)}
				<img src={item} alt={t('media.imageAlt')} />
			{/each}
		</div>
	{:else if kind === 'video'}
		<p class="fs-muted">{t('media.videoSelected')}</p>
	{/if}
	{#if onremove}
		<Button variant="ghost" testid="popup-remove-media" onclick={onremove}
			>{t('common.remove')}</Button
		>
	{/if}
</div>

<style>
	.fs-media-grid {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.fs-media img {
		max-width: 180px;
		max-height: 150px;
		border-radius: 5px;
		border: 1px solid var(--border);
		object-fit: contain;
	}
	.fs-media.dimmed {
		opacity: 0.45;
	}
</style>
