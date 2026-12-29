<script lang="ts">
	import { untrack } from 'svelte'
	import { t } from '../i18n'
	import { allRoles } from '../../prompt/getSystemRole'
	import { DEFAULT_ROLE_ID, MODEL_PARAM_DEFAULTS } from '../../model/schema'
	import type { FsDefaults, FsRoles, Sampling } from '../../model/types'

	let {
		defaults,
		roles,
		onsave,
	}: {
		defaults: FsDefaults
		roles: FsRoles
		onsave: (next: FsDefaults) => Promise<boolean> | boolean
	} = $props()

	let wordCount = $state<string | number | null>(untrack(() => defaults.wordCount))
	let roleId = $state(untrack(() => defaults.roleId))
	let sampling = $state<Sampling>(untrack(() => JSON.parse(JSON.stringify(defaults.sampling))))
	let message = $state('')

	const roleOptions = $derived([...new Set(allRoles(roles).map((role) => role.id))])
	const samplingRows: {
		key: keyof Sampling
		label: string
		min: number
		max: number
	}[] = [
		{ key: 'temperature', label: t('answer.temperature'), min: 0, max: 2 },
		{ key: 'top_p', label: t('answer.topP'), min: 0, max: 1 },
		{ key: 'frequency_penalty', label: t('answer.frequencyPenalty'), min: -2, max: 2 },
		{ key: 'presence_penalty', label: t('answer.presencePenalty'), min: -2, max: 2 },
	]

	function finiteOr(value: unknown, fallback: number): number {
		const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
		return typeof n === 'number' && Number.isFinite(n) ? n : fallback
	}

	async function save(): Promise<void> {
		message = ''
		const wRaw = finiteOr(wordCount, defaults.wordCount || 50)
		const w = Math.min(500, Math.max(3, Math.round(wRaw)))
		wordCount = w
		const nextSampling = JSON.parse(JSON.stringify(sampling)) as Sampling
		for (const row of samplingRows) {
			const raw = nextSampling[row.key].value as unknown
			const fallback = finiteOr(defaults.sampling[row.key]?.value, MODEL_PARAM_DEFAULTS[row.key])
			const n = typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback
			const clamped = Math.min(row.max, Math.max(row.min, n))
			nextSampling[row.key].value = clamped
			sampling[row.key].value = clamped
		}
		const validRole = roleOptions.includes(roleId) ? roleId : DEFAULT_ROLE_ID
		roleId = validRole
		if (await onsave({ ...defaults, wordCount: w, roleId: validRole, sampling: nextSampling })) {
			message = t('common.saved')
		}
	}
</script>

<section class="fs-card" data-testid="sampling-form">
	<div class="fs-field">
		<label class="fs-label" for="word-count">{t('answer.wordCount')}</label>
		<input
			class="fs-input"
			id="word-count"
			data-testid="word-count-input"
			type="number"
			min="3"
			max="500"
			bind:value={wordCount}
		/>
	</div>
	<div class="fs-field">
		<label class="fs-label" for="default-role">{t('answer.defaultRole')}</label>
		<select
			class="fs-select"
			id="default-role"
			data-testid="default-role-select"
			bind:value={roleId}
		>
			{#each roleOptions as id (id)}<option value={id}>{id}</option>{/each}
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
				<input
					class="fs-input"
					style="max-width:120px"
					type="number"
					step="0.01"
					min={row.min}
					max={row.max}
					aria-label={row.label}
					bind:value={sampling[row.key].value}
				/>
			</div>
		{/each}
	</fieldset>

	<div class="fs-actions">
		<button
			class="fs-btn fs-btn-primary"
			type="button"
			data-testid="sampling-save"
			onclick={() => void save()}
		>
			{t('common.save')}
		</button>
		{#if message}<span class="fs-muted" role="status">{message}</span>{/if}
	</div>
</section>

<style>
	.fs-field {
		margin-bottom: 16px;
	}
	.fs-sampling-row {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 12px;
		padding: 6px 0;
	}
	.fs-actions {
		margin-bottom: 0;
	}
	fieldset {
		border: 1px solid var(--border);
		border-radius: var(--radius-panel);
		padding: 12px 16px;
		margin: 0 0 16px;
	}
</style>
