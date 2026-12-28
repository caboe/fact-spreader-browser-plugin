<script lang="ts">
	import { untrack } from 'svelte'
	import { t } from '../i18n'
	import {
		ENDPOINT_TEMPLATES,
		LOCAL_ENDPOINT_TEMPLATES,
		CLOUD_ENDPOINT_TEMPLATES,
	} from './templates'
	import ModelPicker from './ModelPicker.svelte'
	import type { Endpoint } from '../../model/types'

	let {
		endpoint,
		isNew = false,
		existingTitles = [],
		onsave,
		oncancel,
		ondelete,
	}: {
		endpoint: Endpoint
		isNew?: boolean
		existingTitles?: string[]
		onsave: (endpoint: Endpoint) => Promise<void> | void
		oncancel: () => void
		ondelete?: () => void
	} = $props()

	let form = $state<Endpoint>(untrack(() => JSON.parse(JSON.stringify(endpoint))))
	let maxTokensText = $state(untrack(() => (endpoint.maxTokens ? String(endpoint.maxTokens) : '')))
	let modelsUrlText = $state(untrack(() => endpoint.modelsUrl ?? ''))
	let message = $state('')
	let errorKey = $state('')
	let testing = $state(false)
	let loadingModels = $state(false)
	let modelEditedManually = $state(false)
	let fetchSeq = 0

	function providerSignature(): string {
		return JSON.stringify([form.url.trim(), form.apiKey.trim(), form.apiType, modelsUrlText.trim()])
	}

	function hasValidHttpUrl(value: string): boolean {
		try {
			const parsed = new URL(value)
			return parsed.protocol === 'http:' || parsed.protocol === 'https:'
		} catch {
			return false
		}
	}

	// Signature already fetched (or in flight), to avoid duplicate automatic loads.
	let lastHandledSignature = untrack(() => (endpoint.models ? providerSignature() : ''))

	function applyTemplate(event: Event): void {
		const key = (event.currentTarget as HTMLSelectElement).value
		const template = ENDPOINT_TEMPLATES.find((entry) => entry.key === key)
		if (!template) return
		form.title = template.title
		form.url = template.url
		form.model = template.model
		form.apiType = template.apiType
		form.rolePlacement = template.rolePlacement
		form.canProcessVideo = template.canProcessVideo
		modelsUrlText = ''
		form.models = null
		modelEditedManually = false
		lastHandledSignature = providerSignature()
		if (hasValidHttpUrl(form.url)) void loadModels(false, true)
	}

	$effect(() => {
		const signature = providerSignature()
		const url = form.url.trim()
		if (signature === lastHandledSignature || !hasValidHttpUrl(url)) return
		const timer = setTimeout(() => {
			lastHandledSignature = signature
			void loadModels(false, true)
		}, 600)
		return () => clearTimeout(timer)
	})

	function setApiType(event: Event): void {
		const value = (event.currentTarget as HTMLSelectElement).value as Endpoint['apiType']
		form.apiType = value
		if (value !== 'gemini') form.canProcessVideo = false
	}

	async function loadModels(force = false, silent = false): Promise<void> {
		const seq = ++fetchSeq
		lastHandledSignature = providerSignature()
		errorKey = ''
		message = ''
		loadingModels = true
		try {
			const response = await chrome.runtime.sendMessage({
				type: 'listModels',
				endpointDraft: { ...form, modelsUrl: modelsUrlText.trim() || undefined },
				force,
			})
			if (seq !== fetchSeq) return
			if (response?.ok) {
				const list = response.models as string[]
				form.models = { list, fetchedAt: response.fetchedAt as number }
				form.modelMode = 'auto'
				if (
					list.length &&
					((!list.includes(form.model) && (!silent || !modelEditedManually)) || !form.model)
				) {
					form.model = list[0]
				}
			} else if (!silent) {
				errorKey = 'error.' + (response?.code ?? 'STORAGE_ERROR')
			}
		} catch {
			if (seq === fetchSeq && !silent) errorKey = 'error.NETWORK'
		} finally {
			if (seq === fetchSeq) loadingModels = false
		}
	}

	async function test(): Promise<void> {
		testing = true
		errorKey = ''
		message = ''
		const response = await chrome.runtime.sendMessage({
			type: 'testEndpoint',
			endpointDraft: { ...form, modelsUrl: modelsUrlText.trim() || undefined },
		})
		testing = false
		if (response?.ok) {
			message = t('endpoint.testOk', {
				ms: response.latencyMs as number,
				model: response.model as string,
			})
		} else {
			errorKey = 'error.' + (response?.code ?? 'STORAGE_ERROR')
		}
	}

	async function save(): Promise<void> {
		errorKey = ''
		const title = form.title.trim()
		const url = form.url.trim()
		if (!title || !url) {
			errorKey = 'error.EMPTY_INPUT'
			return
		}
		if (existingTitles.includes(title)) {
			errorKey = 'endpoint.duplicate'
			return
		}
		const maxTokens =
			maxTokensText.trim() === '' ? undefined : Math.max(1, Math.round(Number(maxTokensText)))
		const next: Endpoint = {
			...form,
			title,
			url,
			model: form.model.trim(),
			apiKey: form.apiKey.trim(),
			apiType: form.apiType,
			modelsUrl: modelsUrlText.trim() || undefined,
			maxTokens: Number.isFinite(maxTokens) ? maxTokens : undefined,
			canProcessVideo: form.apiType === 'gemini' ? form.canProcessVideo : false,
		}
		await onsave(next)
		message = t('common.saved')
	}
</script>

<form
	class="fs-card"
	data-testid="endpoint-form"
	onsubmit={(e) => {
		e.preventDefault()
		void save()
	}}
>
	<h3 style="margin-top:0">{isNew ? t('endpoint.add') : t('endpoint.edit')}</h3>

	{#if isNew}
		<div class="fs-field">
			<label class="fs-label" for="endpoint-template">{t('endpoint.template')}</label>
			<select
				class="fs-select"
				id="endpoint-template"
				data-testid="endpoint-template"
				onchange={applyTemplate}
			>
				<option value="">{t('endpoint.templateNone')}</option>
				<optgroup label={t('endpoint.templateGroupLocal')}>
					{#each LOCAL_ENDPOINT_TEMPLATES as template (template.key)}
						<option value={template.key}>{template.title}</option>
					{/each}
				</optgroup>
				<optgroup label={t('endpoint.templateGroupCloud')}>
					{#each CLOUD_ENDPOINT_TEMPLATES as template (template.key)}
						<option value={template.key}>{template.title}</option>
					{/each}
				</optgroup>
			</select>
		</div>
	{/if}

	<div class="fs-field">
		<label class="fs-label" for="endpoint-title">{t('endpoint.title')}</label>
		<input
			class="fs-input"
			id="endpoint-title"
			data-testid="endpoint-title"
			bind:value={form.title}
		/>
	</div>
	<div class="fs-field">
		<label class="fs-label" for="endpoint-url">{t('endpoint.url')}</label>
		<input
			class="fs-input"
			id="endpoint-url"
			data-testid="endpoint-url"
			type="url"
			bind:value={form.url}
		/>
	</div>
	<div class="fs-field">
		<label class="fs-label" for="endpoint-key">{t('endpoint.apiKey')}</label>
		<input
			class="fs-input"
			id="endpoint-key"
			data-testid="endpoint-api-key"
			type="password"
			autocomplete="off"
			bind:value={form.apiKey}
		/>
		<p class="fs-muted">{t('endpoint.keyHint')}</p>
	</div>
	<div class="fs-field">
		<label class="fs-label" for="endpoint-apittype">{t('endpoint.apiType')}</label>
		<select
			class="fs-select"
			id="endpoint-apittype"
			data-testid="endpoint-api-type"
			value={form.apiType}
			onchange={setApiType}
		>
			<option value="openai">openai</option>
			<option value="anthropic">anthropic</option>
			<option value="gemini">gemini</option>
		</select>
	</div>
	<div class="fs-field">
		<label class="fs-label" for="endpoint-model">{t('endpoint.model')}</label>
		<input
			class="fs-input"
			id="endpoint-model"
			data-testid="endpoint-model"
			bind:value={form.model}
			oninput={() => (modelEditedManually = true)}
		/>
		<ModelPicker
			models={form.models}
			model={form.model}
			onpick={(id) => {
				form.model = id
				modelEditedManually = false
			}}
		/>
		{#if loadingModels}<p class="fs-muted" role="status" data-testid="endpoint-models-loading">
				{t('state.LOADING')}
			</p>{/if}
		<div class="fs-inline-actions">
			<button
				class="fs-btn fs-btn-secondary"
				type="button"
				data-testid="endpoint-load-models"
				onclick={() => void loadModels(false)}
				disabled={loadingModels}>{t('endpoint.loadModels')}</button
			>
			{#if form.models}
				<button
					class="fs-btn fs-btn-ghost"
					type="button"
					data-testid="endpoint-refresh-models"
					onclick={() => void loadModels(true)}
					disabled={loadingModels}>{t('endpoint.refreshModels')}</button
				>
			{/if}
		</div>
	</div>
	<div class="fs-field">
		<label class="fs-label" for="endpoint-model-url">{t('endpoint.modelsUrl')}</label>
		<input
			class="fs-input"
			id="endpoint-model-url"
			data-testid="endpoint-models-url"
			bind:value={modelsUrlText}
		/>
	</div>
	<div class="fs-field">
		<label class="fs-label" for="endpoint-placement">{t('endpoint.rolePlacement')}</label>
		<select
			class="fs-select"
			id="endpoint-placement"
			data-testid="endpoint-role-placement"
			bind:value={form.rolePlacement}
		>
			<option value="system">{t('endpoint.placement.system')}</option>
			<option value="inline">{t('endpoint.placement.inline')}</option>
		</select>
	</div>
	<div class="fs-field">
		<label class="fs-label" for="endpoint-max-tokens">{t('endpoint.maxTokens')}</label>
		<input
			class="fs-input"
			id="endpoint-max-tokens"
			data-testid="endpoint-max-tokens"
			type="number"
			min="1"
			bind:value={maxTokensText}
		/>
	</div>
	<label class="fs-check"
		><input type="checkbox" data-testid="endpoint-images" bind:checked={form.canProcessImages} />
		{t('endpoint.canProcessImages')}</label
	>
	<label class="fs-check">
		<input
			type="checkbox"
			data-testid="endpoint-video"
			bind:checked={form.canProcessVideo}
			disabled={form.apiType !== 'gemini'}
		/>
		{t('endpoint.canProcessVideo')}
	</label>

	{#if errorKey}<p class="fs-error" role="alert" data-testid="endpoint-error">
			{errorKey.startsWith('error.') ? t(errorKey) : t(errorKey)}
		</p>{/if}
	{#if message}<p class="fs-muted" role="status">{message}</p>{/if}

	<div class="fs-inline-actions" style="margin-top:12px">
		<button class="fs-btn fs-btn-primary" type="submit" data-testid="endpoint-save"
			>{t('common.save')}</button
		>
		<button
			class="fs-btn fs-btn-secondary"
			type="button"
			data-testid="endpoint-test"
			onclick={() => void test()}
			disabled={testing}>{t('endpoint.test')}</button
		>
		<button class="fs-btn fs-btn-ghost" type="button" onclick={oncancel}
			>{t('common.cancel')}</button
		>
		{#if ondelete}
			<button
				class="fs-btn fs-btn-danger"
				type="button"
				data-testid="endpoint-delete"
				onclick={ondelete}>{t('common.delete')}</button
			>
		{/if}
	</div>
</form>

<style>
	.fs-field {
		margin-bottom: 12px;
	}
	.fs-inline-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		align-items: center;
	}
	.fs-check {
		display: flex;
		gap: 8px;
		align-items: center;
		min-height: 32px;
	}
</style>
