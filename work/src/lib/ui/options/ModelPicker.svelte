<script lang="ts">
	import type { ModelList } from '../../model/types'
	import { t } from '../i18n'

	let {
		models,
		model,
		onpick,
	}: { models: ModelList | null; model: string; onpick: (id: string) => void } = $props()
</script>

{#if models && models.list.length > 0}
	<div class="fs-model-picker">
		<select
			aria-label={t('endpoint.model')}
			class="fs-select"
			id="model-picker-select"
			data-testid="model-picker"
			value={model}
			onchange={(event) => onpick((event.currentTarget as HTMLSelectElement).value)}
		>
			{#each models.list as id (id)}
				<option value={id} selected={id === model}>{id}</option>
			{/each}
		</select>
		<p class="fs-muted">{new Date(models.fetchedAt).toLocaleString()}</p>
	</div>
{/if}

<style>
	.fs-model-picker {
		margin-top: 8px;
	}
</style>
