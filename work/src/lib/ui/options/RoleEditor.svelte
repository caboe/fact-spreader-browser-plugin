<script module lang="ts">
	const openPanels = new Set<string>()
</script>

<script lang="ts">
	import { untrack } from 'svelte'
	import { t } from '../i18n'
	import { basicRoles, roleTemplate } from '../../prompt/roleTemplate'
	import { missingPlaceholders } from '../../prompt/getSystemRole'
	import type { FsRoles, Role } from '../../model/types'

	let { roles, onsave }: { roles: FsRoles; onsave: (next: FsRoles) => Promise<boolean> | boolean } =
		$props()

	let drafts = $state<Record<string, string>>(
		untrack(() =>
			Object.fromEntries(
				basicRoles.map((role) => [role.id, roles.overrides[role.id] ?? role.role]),
			),
		),
	)
	let custom = $state<Role[]>(untrack(() => JSON.parse(JSON.stringify(roles.custom))))
	let templateText = $state(untrack(() => roles.templateOverride ?? roleTemplate))
	let message = $state('')
	let error = $state('')
	function trackOpen(key: string, event: Event): void {
		if ((event.currentTarget as HTMLDetailsElement).open) openPanels.add(key)
		else openPanels.delete(key)
	}

	const missing = $derived(missingPlaceholders(templateText))

	async function saveBuiltin(id: string): Promise<void> {
		message = ''
		error = ''
		const ok = await onsave({ ...roles, overrides: { ...roles.overrides, [id]: drafts[id] } })
		if (ok) message = t('common.saved')
	}

	async function restoreBuiltin(id: string): Promise<void> {
		if (!confirm(t('role.restoreConfirm'))) return
		const nextOverrides = { ...roles.overrides }
		delete nextOverrides[id]
		drafts[id] = basicRoles.find((role) => role.id === id)?.role ?? ''
		error = ''
		message = ''
		const ok = await onsave({ ...roles, overrides: nextOverrides })
		if (ok) message = t('common.saved')
	}

	async function saveCustom(): Promise<void> {
		error = ''
		message = ''
		const cleaned = custom.map((role) => ({ ...role, id: role.id.trim() }))
		if (cleaned.some((role) => !role.id)) {
			error = 'role.idRequired'
			return
		}
		const builtinIds = new Set(basicRoles.map((role) => role.id))
		const ids = cleaned.map((role) => role.id)
		if (new Set(ids).size !== ids.length || ids.some((id) => builtinIds.has(id))) {
			error = 'role.idDuplicate'
			return
		}
		const next = { ...roles, custom: JSON.parse(JSON.stringify(cleaned)) as Role[] }
		if (await onsave(next)) {
			custom = cleaned
			message = t('common.saved')
		}
	}

	function addCustom(): void {
		openPanels.add('custom:' + custom.length)
		custom = [...custom, { id: 'role-' + Date.now().toString(36), role: '' }]
	}

	async function deleteCustom(index: number): Promise<void> {
		if (!confirm(t('role.deleteConfirm'))) return
		error = ''
		message = ''
		const nextCustom = custom.filter((_, i) => i !== index)
		const ok = await onsave({ ...roles, custom: JSON.parse(JSON.stringify(nextCustom)) as Role[] })
		if (ok) {
			custom = nextCustom
			openPanels.delete('custom:' + index)
		}
	}

	async function saveTemplate(): Promise<void> {
		error = ''
		message = ''
		if (await onsave({ ...roles, templateOverride: templateText })) {
			message = t('common.saved')
		}
	}

	async function restoreTemplate(): Promise<void> {
		if (!confirm(t('role.restoreConfirm'))) return
		error = ''
		message = ''
		if (await onsave({ ...roles, templateOverride: undefined })) {
			templateText = roleTemplate
			message = t('common.saved')
		}
	}
</script>

{#snippet chevron()}
	<svg
		class="fs-chevron"
		width="16"
		height="16"
		viewBox="0 0 24 24"
		fill="none"
		stroke="currentColor"
		stroke-width="2"
		stroke-linecap="round"
		stroke-linejoin="round"
		aria-hidden="true"
	>
		<path d="m6 9 6 6 6-6" />
	</svg>
{/snippet}

<div class="fs-role-stack" data-testid="role-editor">
	{#each basicRoles as role (role.id)}
		<article class="fs-card" data-testid={'role-builtin-' + role.id}>
			<details
				open={openPanels.has('builtin:' + role.id)}
				ontoggle={(e) => trackOpen('builtin:' + role.id, e)}
			>
				<summary data-testid={'role-toggle-' + role.id}>
					{@render chevron()}
					<h3>{role.id} <span class="fs-muted">· {t('role.builtin')}</span></h3>
				</summary>
				<label class="fs-label" for={'role-text-' + role.id}>{t('role.text')}</label>
				<textarea
					class="fs-textarea"
					id={'role-text-' + role.id}
					rows="8"
					bind:value={drafts[role.id]}
				></textarea>
				<div class="fs-inline-actions">
					<button
						class="fs-btn fs-btn-primary"
						type="button"
						data-testid={'role-save-' + role.id}
						onclick={() => void saveBuiltin(role.id)}>{t('common.save')}</button
					>
					<button
						class="fs-btn fs-btn-ghost"
						type="button"
						data-testid={'role-restore-' + role.id}
						onclick={() => void restoreBuiltin(role.id)}>{t('role.restore')}</button
					>
				</div>
			</details>
		</article>
	{/each}

	<article class="fs-card">
		<h3>{t('role.custom')}</h3>
		{#each custom as role, index}
			<details
				class="fs-custom-role"
				open={openPanels.has('custom:' + index)}
				ontoggle={(e) => trackOpen('custom:' + index, e)}
			>
				<summary data-testid={'role-custom-toggle-' + index}>
					{@render chevron()}
					<strong>{role.id || t('role.custom')}</strong>
				</summary>
				<label class="fs-label" for={'role-id-' + index}>{t('role.name')} (ID)</label>
				<input class="fs-input" id={'role-id-' + index} bind:value={role.id} />
				<label class="fs-label" for={'role-role-' + index}>{t('role.text')}</label>
				<textarea class="fs-textarea" id={'role-role-' + index} rows="4" bind:value={role.role}
				></textarea>
				<div class="fs-inline-actions" style="margin-bottom:0">
					<button class="fs-btn fs-btn-ghost" type="button" onclick={() => void deleteCustom(index)}
						>{t('common.delete')}</button
					>
				</div>
			</details>
		{/each}
		<div class="fs-inline-actions">
			<button
				class="fs-btn fs-btn-secondary"
				type="button"
				data-testid="role-add"
				onclick={addCustom}>{t('role.new')}</button
			>
			<button
				class="fs-btn fs-btn-primary"
				type="button"
				data-testid="role-save-custom"
				onclick={() => void saveCustom()}>{t('common.save')}</button
			>
		</div>
	</article>

	<article class="fs-card">
		<details open={openPanels.has('template')} ontoggle={(e) => trackOpen('template', e)}>
			<summary data-testid="role-template-toggle">
				{@render chevron()}
				<h3>{t('role.template')}</h3></summary
			>
			<p class="fs-muted">{t('role.templateHint')}</p>
			{#if missing.length > 0}
				<p class="fs-error" role="alert" data-testid="role-template-warning">{t('role.missing')}</p>
			{/if}
			<textarea
				class="fs-textarea"
				aria-label={t('role.template')}
				data-testid="role-template"
				rows="14"
				bind:value={templateText}
			></textarea>
			<div class="fs-inline-actions">
				<button
					class="fs-btn fs-btn-primary"
					type="button"
					data-testid="role-template-save"
					onclick={() => void saveTemplate()}>{t('common.save')}</button
				>
				<button
					class="fs-btn fs-btn-ghost"
					type="button"
					data-testid="role-template-restore"
					onclick={() => void restoreTemplate()}>{t('role.restore')}</button
				>
			</div>
		</details>
	</article>

	{#if error}<p class="fs-error" role="alert">{t(error)}</p>{/if}
	{#if message}<p class="fs-muted" role="status">{message}</p>{/if}
</div>

<style>
	.fs-role-stack {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}
	.fs-role-stack summary {
		cursor: pointer;
		display: flex;
		align-items: center;
		gap: 8px;
		list-style: none;
		user-select: none;
	}
	.fs-role-stack summary::-webkit-details-marker {
		display: none;
	}
	.fs-role-stack summary:hover .fs-chevron {
		color: var(--accent);
	}
	.fs-role-stack summary h3 {
		margin: 0;
	}
	.fs-chevron {
		flex-shrink: 0;
		transition: transform 0.15s ease;
	}
	.fs-role-stack details[open] > summary {
		margin-bottom: 12px;
	}
	.fs-role-stack details[open] > summary .fs-chevron {
		transform: rotate(180deg);
	}
	.fs-custom-role {
		border-bottom: 1px dashed var(--border);
		padding-bottom: 16px;
		margin-bottom: 16px;
	}
	.fs-custom-role:last-of-type {
		border-bottom: none;
		margin-bottom: 0;
		padding-bottom: 0;
	}
	.fs-custom-role .fs-input,
	.fs-custom-role .fs-textarea {
		margin-bottom: 12px;
	}
	.fs-custom-role .fs-label {
		margin-top: 4px;
	}
</style>
