<script lang="ts">
	import { untrack } from 'svelte'
	import { t } from '../i18n'
	import { allRoles } from '../../prompt/getSystemRole'
	import type { FsDefaults, FsRoles, Sampling } from '../../model/types'

	let { defaults, roles, onsave }: {
		defaults: FsDefaults
		roles: FsRoles
		onsave: (next: FsDefaults) => Promise<void> | void
	} = $props()

	let wordCount = $state(untrack(() => defaults.wordCount))
	let roleId = $state(untrack(() => defaults.roleId))
	let sampling = $state<Sampling>(untrack(() => JSON.parse(JSON.stringify(defaults.sampling))))
	let message = $state('')

	const roleOptions = $derived(allRoles(roles).map((role) => role.id))
	const samplingRows: { key: keyof Sampling; label: string }[] = [
		{ key: 'temperature', label: t('answer.temperature') },
		{ key: 'top_p', label: t('answer.topP') },
		{ key: 'frequency_penalty', label: t('answer.frequencyPenalty') },
		{ key: 'presence_penalty', label: t('answer.presencePenalty') },
	]

	async function save(): Promise<void> {
		const w = Math.min(500, Math.max(3, Math.round(Number(wordCount) || 50)))
		wordCount = w
		await onsave({ ...defaults, wordCount: w, roleId, sampling })
		message = t('common.saved')
	}
</script>

<section class="fs-card" data-testid="sampling-form">
	<h2>{t('answer.section')}</h2>
	<div class="fs-field">
		<label class="fs-label" for="word-count">{t('answer.wordCount')}</label>
		<input class="fs-input" id="word-count" data-testid="word-count-input" type="number" min="3" max="500" bind:value={wordCount} />
	</div>
	<div class="fs-field">
		<label class="fs-label" for="default-role">{t('answer.defaultRole')}</label>
		<select class="fs-select" id="default-role" data-testid="default-role-select" bind:value={roleId}>
			{#each roleOptions as id}<option value={id}>{id}</option>{/each}
		</select>
	</div>

	<fieldset>
		<legend class="fs-label">{t('answer.sampling')}</legend>
		{#each samplingRows as row (row.key)}
			<div class="fs-sampling-row" data-testid={'sampling-' + row.key}>
				<label>
					<input type="checkbox" bind:checked={sampling[row.key].enabled} />
					{row.label}
				</label>
				<input class="fs-input" style="max-width:120px" type="number" step="0.01" aria-label={row.label} bind:value={sampling[row.key].value} />
			</div>
		{/each}
	</fieldset>

	<div class="fs-actions">
		<button class="fs-btn fs-btn-primary" type="button" data-testid="sampling-save" onclick={() => void save()}>
			{t('common.save')}
		</button>
		{#if message}<span class="fs-muted" role="status">{message}</span>{/if}
	</div>
</section>

<style>
	.fs-field { margin-bottom: 12px; }
	.fs-sampling-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 4px 0; }
	.fs-actions { display: flex; align-items: center; gap: 10px; }
	fieldset { border: 1px solid var(--border); border-radius: var(--radius-panel); padding: 10px; }
</style>