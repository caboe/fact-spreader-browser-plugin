<script lang="ts">
	import { onMount } from 'svelte'
	import OptionsHeader from './OptionsHeader.svelte'
	import EndpointCard from './EndpointCard.svelte'
	import EndpointForm from './EndpointForm.svelte'
	import RoleEditor from './RoleEditor.svelte'
	import SamplingForm from './SamplingForm.svelte'
	import RagList from './RagList.svelte'
	import PrivacyPanel from './PrivacyPanel.svelte'
	import {
		applyLanguageSetting,
		currentLocale,
		onLocaleChange,
		UI_LOCALE_LABELS,
		UI_LOCALES,
		t,
	} from '../i18n'
	import { DEFAULT_ROLE_ID, KEYS, isUiLanguage } from '../../model/schema'
	import { allRoles } from '../../prompt/getSystemRole'
	import type { Endpoint, FsDefaults, FsRagEndpoints, FsRoles, Settings } from '../../model/types'
	import { emptyEndpoint } from './templates'
	import { toPlainValue } from '../../plain'

	let snapshot = $state<{ settings: Settings } | null>(null)
	let errorKey = $state('')
	let editing = $state<Endpoint | null>(null)
	let editingNew = $state(false)
	let intro = $state(false)
	let version = $state('')
	let loading = $state(true)
	let uiLocale = $state(currentLocale())
	let loadSeq = 0

	$effect(() => {
		document.documentElement.lang = uiLocale
	})

	const settings = $derived(snapshot?.settings ?? null)

	async function load(): Promise<void> {
		const seq = ++loadSeq
		try {
			const response = await chrome.runtime.sendMessage({ type: 'getSnapshot', tabId: 0 })
			if (seq !== loadSeq) return
			if (response?.ok) {
				snapshot = response
				loading = false
			} else {
				errorKey = response?.code ?? 'STORAGE_ERROR'
			}
		} catch {
			if (seq === loadSeq) errorKey = 'STORAGE_ERROR'
		}
	}

	async function saveSettings(key: string, value: unknown): Promise<boolean> {
		errorKey = ''
		const response = await chrome.runtime.sendMessage(
			toPlainValue({ type: 'saveSettings', key, value }),
		)
		if (!response?.ok) {
			errorKey = response?.code ?? 'STORAGE_ERROR'
			return false
		}
		await load()
		return true
	}

	function startAdd(): void {
		editing = emptyEndpoint()
		editingNew = true
	}

	function startEdit(endpoint: Endpoint): void {
		editing = JSON.parse(JSON.stringify(endpoint)) as Endpoint
		editingNew = false
	}

	async function saveEndpoint(endpoint: Endpoint): Promise<boolean> {
		if (!settings) return false
		const exists = settings.endpoints.list.some((entry) => entry.id === endpoint.id)
		const list = exists
			? settings.endpoints.list.map((entry) => (entry.id === endpoint.id ? endpoint : entry))
			: [...settings.endpoints.list, endpoint]
		const selectedId = settings.endpoints.selectedId ?? endpoint.id
		const ok = await saveSettings('endpoints', { ...settings.endpoints, list, selectedId })
		if (ok) editing = null
		return ok
	}

	async function selectEndpoint(endpoint: Endpoint): Promise<void> {
		if (!settings) return
		await saveSettings('endpoints', {
			...settings.endpoints,
			selectedId: endpoint.id,
			lastUsedId: endpoint.id,
		})
	}

	async function deleteEndpoint(endpoint: Endpoint): Promise<void> {
		if (!settings) return
		if (!confirm(t('endpoint.deleteConfirm'))) return
		const list = settings.endpoints.list.filter((entry) => entry.id !== endpoint.id)
		const selectedId =
			settings.endpoints.selectedId === endpoint.id
				? (list[0]?.id ?? null)
				: settings.endpoints.selectedId
		await saveSettings('endpoints', { ...settings.endpoints, list, selectedId })
		if (editing?.id === endpoint.id) editing = null
	}

	async function saveRoles(next: FsRoles): Promise<boolean> {
		const currentDefaults = settings?.defaults
		const ok = await saveSettings('roles', next)
		if (!ok) return false
		// Reset the default role if it was deleted or renamed in this save.
		if (currentDefaults && !allRoles(next).some((role) => role.id === currentDefaults.roleId)) {
			return saveSettings('defaults', { ...currentDefaults, roleId: DEFAULT_ROLE_ID })
		}
		return true
	}

	async function saveDefaults(next: FsDefaults): Promise<boolean> {
		return saveSettings('defaults', next)
	}

	async function saveRag(next: FsRagEndpoints, useRag: boolean): Promise<boolean> {
		const currentDefaults = settings?.defaults
		const ok = await saveSettings('ragEndpoints', next)
		if (!ok || !currentDefaults) return ok
		return saveSettings('defaults', {
			...currentDefaults,
			useRag,
			ragEndpointIds: next.list.map((entry) => entry.id),
		})
	}

	async function changeLanguage(value: string): Promise<void> {
		if (!settings || !isUiLanguage(value)) return
		const ok = await saveSettings('ui', { ...settings.ui, language: value })
		if (ok) applyLanguageSetting(value)
	}

	async function dismissIntro(): Promise<void> {
		if (!settings) return
		await saveSettings('ui', { ...settings.ui, hasSeenIntroduction: true })
		intro = false
		if (location.hash === '#intro')
			history.replaceState(null, '', location.pathname + location.search)
	}

	onMount(() => {
		version = chrome.runtime.getManifest().version
		intro = location.hash === '#intro'
		void (async () => {
			await load()
			if (settings && !settings.ui.hasSeenIntroduction) intro = true
		})()
		const settingsKeys = [KEYS.endpoints, KEYS.roles, KEYS.defaults, KEYS.ragEndpoints, KEYS.ui]
		const listener = (changes: Record<string, chrome.storage.StorageChange>, areaName: string) => {
			if (areaName !== 'local') return
			if (!settingsKeys.some((key) => key in changes)) return
			void load()
		}
		chrome.storage.onChanged.addListener(listener)
		const unsubscribeLocale = onLocaleChange(() => {
			uiLocale = currentLocale()
		})
		return () => {
			chrome.storage.onChanged.removeListener(listener)
			unsubscribeLocale()
		}
	})
</script>

{#key uiLocale}
	<a class="fs-skip-link" href="#start">{t('a11y.skipToContent')}</a>
	<OptionsHeader />

	<main class="fs-page-inner">
		{#if errorKey}
			<p class="fs-error" role="alert">{t('error.' + errorKey)}</p>
		{/if}
		{#if loading}
			<p class="fs-muted">{t('state.LOADING')}</p>
		{/if}

		{#if intro && settings}
			<section class="fs-card" data-testid="intro" id="intro" aria-label={t('intro.title')}>
				<h1 class="fs-page-title">{t('intro.title')}</h1>
				<p>{t('intro.body')}</p>
				<button
					class="fs-btn fs-btn-primary"
					type="button"
					data-testid="intro-start"
					onclick={() => void dismissIntro()}
				>
					{t('intro.start')}
				</button>
			</section>
		{/if}

		{#if settings}
			<section id="start" class="fs-card">
				<h1 class="fs-page-title" data-testid="options-title">{t('app.title')}</h1>
				<p>{t('options.tagline')}</p>
			</section>

			<section id="language" class="fs-card fs-section" aria-labelledby="language-heading">
				<h2 id="language-heading">{t('language.section')}</h2>
				<div>
					<label class="fs-label" for="ui-language">{t('language.label')}</label>
					<select
						id="ui-language"
						class="fs-select"
						data-testid="ui-language-select"
						value={settings.ui.language ?? 'auto'}
						onchange={(event) => void changeLanguage(event.currentTarget.value)}
					>
						<option value="auto">{t('language.auto')}</option>
						{#each UI_LOCALES as locale (locale)}
							<option value={locale}>{UI_LOCALE_LABELS[locale]}</option>
						{/each}
					</select>
					<p class="fs-muted">{t('language.hint')}</p>
				</div>
			</section>

			<section id="endpoints" class="fs-card fs-section" aria-labelledby="endpoints-heading">
				<h2 id="endpoints-heading">{t('endpoint.section')}</h2>
				{#if settings.endpoints.list.length === 0}
					<p class="fs-muted">{t('endpoint.empty')}</p>
				{/if}
				<div class="fs-stack">
					{#each settings.endpoints.list as endpoint (endpoint.id)}
						<EndpointCard
							{endpoint}
							selected={settings.endpoints.selectedId === endpoint.id}
							onselect={() => void selectEndpoint(endpoint)}
							onedit={() => startEdit(endpoint)}
							ondelete={() => void deleteEndpoint(endpoint)}
						/>
					{/each}
				</div>
				{#if editing}
					{#key editing.id + ':' + editingNew}
						<EndpointForm
							endpoint={editing}
							isNew={editingNew}
							existingTitles={settings.endpoints.list
								.filter((entry) => entry.id !== editing?.id)
								.map((entry) => entry.title)}
							onsave={saveEndpoint}
							oncancel={() => (editing = null)}
						/>
					{/key}
				{:else}
					<button
						class="fs-btn fs-btn-secondary"
						type="button"
						data-testid="endpoint-add"
						onclick={startAdd}
					>
						{t('endpoint.add')}
					</button>
				{/if}
			</section>

			<section id="roles" class="fs-card fs-section" aria-labelledby="roles-heading">
				<h2 id="roles-heading">{t('role.section')}</h2>
				<RoleEditor roles={settings.roles} onsave={saveRoles} />
			</section>

			<section id="answer" class="fs-card fs-section" aria-labelledby="answer-heading">
				<h2 id="answer-heading">{t('answer.section')}</h2>
				<SamplingForm defaults={settings.defaults} roles={settings.roles} onsave={saveDefaults} />
			</section>

			<section id="rag" class="fs-card fs-section" aria-labelledby="rag-heading">
				<h2 id="rag-heading">{t('rag.section')}</h2>
				<RagList
					ragEndpoints={settings.ragEndpoints}
					useRag={settings.defaults.useRag}
					onsave={saveRag}
				/>
			</section>

			<section id="privacy" class="fs-card" aria-labelledby="privacy-heading">
				<PrivacyPanel {version} />
			</section>
		{/if}
	</main>
{/key}

<style>
	.fs-skip-link {
		position: absolute;
		top: -100px;
		left: 8px;
		z-index: var(--z-skip);
		background: var(--surface-raised);
		padding: 8px 12px;
	}
	.fs-skip-link:focus {
		top: 8px;
	}
	main > section {
		margin-top: 24px;
	}
	main > section:not(#start) {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}
	main > section > h2 {
		margin-bottom: 0;
	}
	main > section > .fs-btn {
		align-self: flex-start;
	}
	.fs-stack {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}
</style>
