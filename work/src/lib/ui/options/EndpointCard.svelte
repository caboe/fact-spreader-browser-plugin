<script lang="ts">
	import { t } from '../i18n'
	import type { Endpoint } from '../../model/types'

	let {
		endpoint,
		selected,
		onselect,
		onedit,
		ondelete,
	}: {
		endpoint: Endpoint
		selected: boolean
		onselect: () => void
		onedit: () => void
		ondelete: () => void
	} = $props()
</script>

<article class="fs-card" data-testid="endpoint-card">
	<div class="fs-card-head">
		<h3>{endpoint.title}</h3>
		{#if selected}<span class="fs-status">{t('endpoint.selected')}</span>{/if}
	</div>
	<p class="fs-muted">{endpoint.url}</p>
	<p class="fs-muted">{endpoint.model} · {endpoint.apiType}</p>
	<div class="fs-inline-actions">
		{#if !selected}
			<button
				class="fs-btn fs-btn-secondary"
				type="button"
				data-testid="endpoint-select"
				onclick={onselect}>{t('endpoint.select')}</button
			>
		{/if}
		<button class="fs-btn fs-btn-ghost" type="button" data-testid="endpoint-edit" onclick={onedit}
			>{t('common.edit')}</button
		>
		<button
			class="fs-btn fs-btn-ghost"
			type="button"
			data-testid="endpoint-remove"
			onclick={ondelete}>{t('common.delete')}</button
		>
	</div>
</article>

<style>
	.fs-card-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		margin-bottom: 8px;
	}
	.fs-card-head h3 {
		margin: 0;
	}
	.fs-inline-actions {
		margin-bottom: 0;
	}
</style>
