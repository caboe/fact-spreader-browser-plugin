<script lang="ts">
	import { untrack } from 'svelte'
	import { t } from '../i18n'
	import {
		ENDPOINT_TEMPLATES,
		LOCAL_ENDPOINT_TEMPLATES,
		CLOUD_ENDPOINT_TEMPLATES,
	} from './templates'
	import ModelPicker from './ModelPicker.svelte'
	import {
		extensionOrigin,
		isInsecureRemoteHttpUrl,
		isLocalEndpointUrl,
		ollamaServeCommand,
		splashServeCommand,
		unslothEnvVar,
	} from './localAccess'
	import type { Endpoint } from '../../model/types'
	import { toPlainValue } from '../../plain'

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
		onsave: (endpoint: Endpoint) => Promise<boolean> | boolean
		oncancel: () => void
		ondelete?: () => void
	} = $props()

	let form = $state<Endpoint>(untrack(() => JSON.parse(JSON.stringify(endpoint))))
	let maxTokensText = $state<string | number | null>(
		untrack(() => (endpoint.maxTokens ? String(endpoint.maxTokens) : '')),
	)
	let modelsUrlText = $state(untrack(() => endpoint.modelsUrl ?? ''))
	let message = $state('')
	let errorKey = $state('')
	let testing = $state(false)
	let loadingModels = $state(false)
	let modelEditedManually = $state(false)
	let fetchSeq = 0
	let localHintOpen = $state(false)
	let localTrouble = $state(false)
	let copiedKey = $state('')
	const origin = extensionOrigin()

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
			const response = await chrome.runtime.sendMessage(
				toPlainValue({
					type: 'listModels',
					endpointDraft: { ...form, modelsUrl: modelsUrlText.trim() || undefined },
					force,
				}),
			)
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
				localTrouble = false
			} else if (!silent) {
				errorKey = 'error.' + (response?.code ?? 'STORAGE_ERROR')
				markLocalFailure(response?.code)
			}
		} catch {
			if (seq === fetchSeq && !silent) {
				errorKey = 'error.NETWORK'
				markLocalFailure('NETWORK')
			}
		} finally {
			if (seq === fetchSeq) loadingModels = false
		}
	}

	function markLocalFailure(code: unknown): void {
		// Splash, Ollama and others reject unlisted browser origins with 403 and no
		// CORS headers, which the extension sees as a network error (or AUTH_FAILED).
		if (isLocalEndpointUrl(form.url) && (code === 'NETWORK' || code === 'AUTH_FAILED')) {
			localTrouble = true
			localHintOpen = true
		}
	}

	async function test(): Promise<void> {
		testing = true
		errorKey = ''
		message = ''
		try {
			const response = await chrome.runtime.sendMessage(
				toPlainValue({
					type: 'testEndpoint',
					endpointDraft: { ...form, modelsUrl: modelsUrlText.trim() || undefined },
				}),
			)
			if (response?.ok) {
				localTrouble = false
				message = t('endpoint.testOk', {
					ms: response.latencyMs as number,
					model: response.model as string,
				})
			} else {
				const code = response?.code ?? 'STORAGE_ERROR'
				errorKey = 'error.' + code
				markLocalFailure(code)
			}
		} catch {
			errorKey = 'error.NETWORK'
			markLocalFailure('NETWORK')
		} finally {
			testing = false
		}
	}

	async function copyValue(value: string, key: string): Promise<void> {
		try {
			await navigator.clipboard.writeText(value)
			copiedKey = key
			setTimeout(() => {
				if (copiedKey === key) copiedKey = ''
			}, 2000)
		} catch {
			// clipboard access denied
		}
	}

	async function save(): Promise<void> {
		errorKey = ''
		message = ''
		try {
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
			if (isInsecureRemoteHttpUrl(url) && !confirm(t('endpoint.insecureHttpConfirm'))) {
				return
			}
			const modelsUrlTrimmed = modelsUrlText.trim()
			if (
				modelsUrlTrimmed &&
				isInsecureRemoteHttpUrl(modelsUrlTrimmed) &&
				!confirm(t('endpoint.insecureHttpConfirm'))
			) {
				return
			}
			const maxTokensRaw = String(maxTokensText ?? '').trim()
			let maxTokens: number | undefined = undefined
			if (maxTokensRaw !== '') {
				const n = Number(maxTokensRaw)
				if (!Number.isFinite(n) || n < 1) {
					errorKey = 'endpoint.invalidMaxTokens'
					return
				}
				maxTokens = Math.max(1, Math.round(n))
			}
			const next: Endpoint = {
				...form,
				title,
				url,
				model: form.model.trim(),
				apiKey: form.apiKey.trim(),
				apiType: form.apiType,
				modelsUrl: modelsUrlText.trim() || undefined,
				maxTokens,
				canProcessVideo: form.apiType === 'gemini' ? form.canProcessVideo : false,
			}
			if (await onsave(next)) message = t('common.saved')
		} catch {
			errorKey = 'STORAGE_ERROR'
		}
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
	<h3>{isNew ? t('endpoint.add') : t('endpoint.edit')}</h3>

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

	{#if isLocalEndpointUrl(form.url)}
		{#snippet helpIcon(tip: string)}
			<span class="fs-help-icon" role="img" aria-label={tip} title={tip}>?</span>
		{/snippet}
		<details class="fs-local-hint" bind:open={localHintOpen} data-testid="local-access-hint">
			<summary>
				<span class="fs-hint-label"
					>{@render helpIcon(t('endpoint.localAccess.tip'))}{t('endpoint.localAccess.title')}</span
				>
			</summary>
			<p class="fs-muted">{t('endpoint.localAccess.why', { origin })}</p>
			<div class="fs-local-row">
				<code data-testid="local-origin">{origin}</code>
				<button
					class="fs-btn fs-btn-secondary fs-copy-btn"
					type="button"
					data-testid="copy-origin"
					onclick={() => void copyValue(origin, 'origin')}
					>{copiedKey === 'origin' ? t('common.copied') : t('common.copy')}</button
				>
			</div>

			<p class="fs-label fs-hint-label">
				{@render helpIcon(t('endpoint.localAccess.splashTip'))}{t(
					'endpoint.localAccess.splashLabel',
				)}
			</p>
			<code class="fs-local-cmd" data-testid="splash-command"
				>{splashServeCommand(form.url, form.model, origin)}</code
			>
			<div class="fs-local-actions">
				<button
					class="fs-btn fs-btn-secondary fs-copy-btn"
					type="button"
					data-testid="copy-splash-command"
					onclick={() => void copyValue(splashServeCommand(form.url, form.model, origin), 'splash')}
					>{copiedKey === 'splash' ? t('common.copied') : t('common.copy')}</button
				>
			</div>

			<p class="fs-label fs-hint-label">
				{@render helpIcon(t('endpoint.localAccess.ollamaTip'))}{t(
					'endpoint.localAccess.ollamaLabel',
				)}
			</p>
			<code class="fs-local-cmd" data-testid="ollama-command">{ollamaServeCommand(origin)}</code>
			<div class="fs-local-actions">
				<button
					class="fs-btn fs-btn-secondary fs-copy-btn"
					type="button"
					data-testid="copy-ollama-command"
					onclick={() => void copyValue(ollamaServeCommand(origin), 'ollama')}
					>{copiedKey === 'ollama' ? t('common.copied') : t('common.copy')}</button
				>
			</div>

			<p class="fs-label fs-hint-label" data-testid="unsloth-label">
				{@render helpIcon(t('endpoint.localAccess.unslothTip'))}{t(
					'endpoint.localAccess.unslothLabel',
				)}
			</p>
			<p class="fs-muted" data-testid="unsloth-text">{t('endpoint.localAccess.unslothText')}</p>
			<code class="fs-local-cmd" data-testid="unsloth-command">{unslothEnvVar(origin)}</code>
			<div class="fs-local-actions">
				<button
					class="fs-btn fs-btn-secondary fs-copy-btn"
					type="button"
					data-testid="copy-unsloth-env"
					onclick={() => void copyValue(unslothEnvVar(origin), 'unsloth')}
					>{copiedKey === 'unsloth' ? t('common.copied') : t('common.copy')}</button
				>
			</div>

			<p class="fs-muted">{t('endpoint.localAccess.otherHint')}</p>
		</details>
	{/if}

	{#if errorKey}<p class="fs-error" role="alert" data-testid="endpoint-error">
			{t(
				errorKey.startsWith('error.') || errorKey.startsWith('endpoint.')
					? errorKey
					: 'error.' + errorKey,
			)}
		</p>{/if}
	{#if localTrouble && errorKey}
		<p class="fs-muted fs-local-trouble" data-testid="local-trouble-hint">
			{t('endpoint.localAccess.errorHint')}
		</p>
	{/if}
	{#if message}<p class="fs-muted" role="status">{message}</p>{/if}

	<div class="fs-inline-actions">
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
		margin-bottom: 16px;
	}
	.fs-inline-actions {
		margin-bottom: 0;
	}
	.fs-check {
		display: flex;
		gap: 8px;
		align-items: center;
		min-height: 36px;
		margin-bottom: 4px;
	}
	.fs-local-hint {
		margin-bottom: 16px;
		padding: 10px 12px;
		border: 1px solid var(--fs-border, #cbd5e1);
		border-radius: 8px;
	}
	.fs-local-hint summary {
		cursor: pointer;
		font-weight: 600;
	}
	.fs-local-hint summary .fs-hint-label {
		display: inline-flex;
		vertical-align: middle;
		margin-left: 2px;
	}
	.fs-hint-label {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.fs-help-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		width: 18px;
		height: 18px;
		border-radius: 50%;
		border: 1.5px solid currentColor;
		font-size: 12px;
		font-weight: 700;
		line-height: 1;
		opacity: 0.75;
		cursor: help;
	}
	.fs-help-icon:hover {
		opacity: 1;
	}
	.fs-local-cmd {
		display: block;
		padding: 8px;
		margin-bottom: 6px;
		border-radius: 6px;
		background: rgba(100, 116, 139, 0.14);
		font-family: monospace;
		font-size: 0.85em;
		word-break: break-all;
		user-select: all;
	}
	.fs-local-row {
		display: flex;
		gap: 8px;
		align-items: center;
		flex-wrap: wrap;
		margin-bottom: 10px;
	}
	.fs-local-actions {
		display: flex;
		gap: 8px;
		margin-bottom: 10px;
	}
	.fs-copy-btn {
		min-height: 32px;
	}
	.fs-local-trouble {
		margin-bottom: 12px;
	}
</style>
