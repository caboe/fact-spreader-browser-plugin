<script lang="ts">
	import { untrack } from 'svelte'
	import { t } from '../i18n'
	import { basicRoles, roleTemplate } from '../../prompt/roleTemplate'
	import { missingPlaceholders } from '../../prompt/getSystemRole'
	import type { FsRoles, Role } from '../../model/types'

	let { roles, onsave }: { roles: FsRoles; onsave: (next: FsRoles) => Promise<void> | void } = $props()

	let drafts = $state<Record<string, string>>(
		untrack(() => Object.fromEntries(basicRoles.map((role) => [role.id, roles.overrides[role.id] ?? role.role]))),
	)
	let custom = $state<Role[]>(untrack(() => JSON.parse(JSON.stringify(roles.custom))))
	let templateText = $state(untrack(() => roles.templateOverride ?? roleTemplate))
	let message = $state('')
	let error = $state('')

	const missing = $derived(missingPlaceholders(templateText))

	async function saveBuiltin(id: string): Promise<void> {
		message = ''
		await onsave({ ...roles, overrides: { ...roles.overrides, [id]: drafts[id] } })
		message = t('common.saved')
	}

	async function restoreBuiltin(id: string): Promise<void> {
		if (!confirm(t('role.restoreConfirm'))) return
		const nextOverrides = { ...roles.overrides }
		delete nextOverrides[id]
		drafts[id] = basicRoles.find((role) => role.id === id)?.role ?? ''
		await onsave({ ...roles, overrides: nextOverrides })
		message = t('common.saved')
	}

	async function saveCustom(): Promise<void> {
		error = ''
		if (custom.some((role) => !role.id.trim())) {
			error = 'error.INVALID_KEY'
			return
		}
		await onsave({ ...roles, custom: JSON.parse(JSON.stringify(custom)) })
		message = t('common.saved')
	}

	function addCustom(): void {
		custom = [...custom, { id: 'role-' + Date.now().toString(36), role: '' }]
	}

	async function deleteCustom(index: number): Promise<void> {
		if (!confirm(t('role.deleteConfirm'))) return
		custom = custom.filter((_, i) => i !== index)
		await onsave({ ...roles, custom: JSON.parse(JSON.stringify(custom)) })
	}

	async function saveTemplate(): Promise<void> {
		await onsave({ ...roles, templateOverride: templateText })
		message = t('common.saved')
	}

	async function restoreTemplate(): Promise<void> {
		if (!confirm(t('role.restoreConfirm'))) return
		templateText = roleTemplate
		await onsave({ ...roles, templateOverride: undefined })
		message = t('common.saved')
	}
</script>

<div class="fs-role-stack" data-testid="role-editor">

	{#each basicRoles as role (role.id)}
		<article class="fs-card" data-testid={'role-builtin-' + role.id}>
			<h3>{role.id} <span class="fs-muted">· {t('role.builtin')}</span></h3>
			<label class="fs-label" for={'role-text-' + role.id}>{t('role.text')}</label>
			<textarea class="fs-textarea" id={'role-text-' + role.id} rows="8" bind:value={drafts[role.id]}></textarea>
			<div class="fs-inline-actions">
				<button class="fs-btn fs-btn-primary" type="button" data-testid={'role-save-' + role.id} onclick={() => void saveBuiltin(role.id)}>{t('common.save')}</button>
				<button class="fs-btn fs-btn-ghost" type="button" data-testid={'role-restore-' + role.id} onclick={() => void restoreBuiltin(role.id)}>{t('role.restore')}</button>
			</div>
		</article>
	{/each}

	<article class="fs-card">
		<h3>{t('role.custom')}</h3>
		{#each custom as role, index (role.id)}
			<div class="fs-custom-role">
				<label class="fs-label" for={'role-id-' + index}>{t('role.name')} (ID)</label>
				<input class="fs-input" id={'role-id-' + index} bind:value={role.id} />
				<label class="fs-label" for={'role-role-' + index}>{t('role.text')}</label>
				<textarea class="fs-textarea" id={'role-role-' + index} rows="4" bind:value={role.role}></textarea>
				<div class="fs-inline-actions" style="margin-bottom:0">
					<button class="fs-btn fs-btn-ghost" type="button" onclick={() => void deleteCustom(index)}>{t('common.delete')}</button>
				</div>
			</div>
		{/each}
		<div class="fs-inline-actions">
			<button class="fs-btn fs-btn-secondary" type="button" data-testid="role-add" onclick={addCustom}>{t('role.new')}</button>
			<button class="fs-btn fs-btn-primary" type="button" data-testid="role-save-custom" onclick={() => void saveCustom()}>{t('common.save')}</button>
		</div>
	</article>

	<article class="fs-card">
		<h3>{t('role.template')}</h3>
		<p class="fs-muted">{t('role.templateHint')}</p>
		{#if missing.length > 0}
			<p class="fs-error" role="alert" data-testid="role-template-warning">{t('role.missing')}</p>
		{/if}
		<textarea class="fs-textarea" aria-label={t('role.template')} data-testid="role-template" rows="14" bind:value={templateText}></textarea>
		<div class="fs-inline-actions">
			<button class="fs-btn fs-btn-primary" type="button" data-testid="role-template-save" onclick={() => void saveTemplate()}>{t('common.save')}</button>
			<button class="fs-btn fs-btn-ghost" type="button" data-testid="role-template-restore" onclick={() => void restoreTemplate()}>{t('role.restore')}</button>
		</div>
	</article>

	{#if error}<p class="fs-error" role="alert">{t(error)}</p>{/if}
	{#if message}<p class="fs-muted" role="status">{message}</p>{/if}
</div>

<style>
	.fs-role-stack { display: flex; flex-direction: column; gap: 16px; }
	.fs-custom-role { border-bottom: 1px dashed var(--border); padding-bottom: 16px; margin-bottom: 16px; }
	.fs-custom-role .fs-input, .fs-custom-role .fs-textarea { margin-bottom: 12px; }
	.fs-custom-role .fs-label { margin-top: 4px; }
</style>