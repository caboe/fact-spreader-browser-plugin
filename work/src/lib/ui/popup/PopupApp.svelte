<script lang="ts">
	import { onMount, tick } from 'svelte'
	import Button from '../primitives/Button.svelte'
	import Textarea from '../primitives/Textarea.svelte'
	import StatusBadge from '../primitives/StatusBadge.svelte'
	import Progress from '../primitives/Progress.svelte'
	import SourceLine from './SourceLine.svelte'
	import MediaPreview from './MediaPreview.svelte'
	import ConflictDialog from './ConflictDialog.svelte'
	import Dialog from '../primitives/Dialog.svelte'
	import { DEFAULT_ROLE_ID } from '../../model/schema'
	import type { ActiveInput, Draft, Snapshot } from '../../model/types'
	import { allRoles } from '../../prompt/getSystemRole'
	import { currentLocale, onLocaleChange, t } from '../i18n'
	import { toPlainValue } from '../../plain'

	let snapshot = $state<Snapshot | null>(null)
	let tabId = $state<number | null>(null)
	let text = $state('')
	let syncedText = $state('')
	let contextText = $state('')
	let syncedContext = $state('')
	let contextOpen = $state(false)
	let contextSaveTimer: ReturnType<typeof setTimeout> | null = null
	let notice = $state('')
	let noticeInfo = $state(false)
	let saveTimer: ReturnType<typeof setTimeout> | null = null
	let applyingSelection = false
	let showRunConflict = $state(false)
	let mediaById = $state<Record<string, string>>({})
	let contextMediaById = $state<Record<string, string>>({})
	let seenSent = $state('')
	let starting = $state(false)
	let refreshSeq = 0
	let lastAutoApplySig = ''
	let uiLocale = $state(currentLocale())

	$effect(() => {
		document.documentElement.lang = uiLocale
	})

	function draftImageIds(draft: Draft | null | undefined): string[] {
		const input = draft?.input
		if (!input || input.kind !== 'image') return []
		if (input.mediaIds?.length) return input.mediaIds
		return input.mediaId ? [input.mediaId] : []
	}

	function contextImageIds(draft: Draft | null | undefined): string[] {
		return draft?.context.mediaIds ?? []
	}

	function draftHasImages(draft: Draft | null | undefined): boolean {
		return draftImageIds(draft).length > 0
	}

	function draftHasPageSelection(draft: Draft | null | undefined): boolean {
		if (!draft) return false
		if (draftHasImages(draft) || draft.input.kind === 'video') return true
		return draft.input.source === 'selection' && Boolean((draft.input.text ?? '').trim())
	}

	function draftTextValue(draft: Draft | null | undefined): string {
		if (!draft) return ''
		if (draft.activeInput === 'manual') {
			return draft.manualText ?? (draftHasImages(draft) ? '' : (draft.input.text ?? ''))
		}
		if (draftHasImages(draft)) return draft.manualText ?? ''
		if (draftHasPageSelection(draft)) return draft.manualText ?? ''
		return draft.input.text ?? ''
	}

	function textPatch(value: string) {
		if (draftHasPageSelection(snapshot?.draft)) {
			// Keep the original page selection in input.text; manual input lives in manualText.
			return { manualText: value, activeInput: 'manual' as ActiveInput }
		}
		return {
			manualText: value,
			activeInput: 'manual' as ActiveInput,
			input: { text: value, edited: true },
		}
	}

	function showError(code: string): void {
		noticeInfo = false
		notice = code
	}

	async function refresh(): Promise<void> {
		if (tabId === null) return
		const seq = ++refreshSeq
		const response = await chrome.runtime.sendMessage({ type: 'getSnapshot', tabId })
		// Ignore stale responses when several refreshes overlap during streaming.
		if (seq !== refreshSeq) return
		if (response?.ok === true) {
			snapshot = response as Snapshot
			const draftText = draftTextValue(snapshot.draft)
			if (draftText !== syncedText && !saveTimer) {
				text = draftText
				syncedText = draftText
			}
			const draftContext = snapshot.draft?.context.text ?? ''
			if (draftContext !== syncedContext && !contextSaveTimer) {
				contextText = draftContext
				syncedContext = draftContext
				if (draftContext.trim()) contextOpen = true
			}
			await afterSnapshot(snapshot)
		} else {
			showError(response?.code ?? 'STORAGE_ERROR')
		}
	}

	async function afterSnapshot(snap: Snapshot): Promise<void> {
		if (tabId === null) return
		const empty = isSlotEmpty(snap)
		const sel = snap.capture.selection
		const sig = sel ? `${sel.url}:${sel.text.length}:${(sel.imageSrcs ?? []).join(',')}` : ''
		if (
			sel &&
			empty &&
			!isActiveHere &&
			snap.activeRun?.tabId !== tabId &&
			!applyingSelection &&
			sig !== lastAutoApplySig
		) {
			lastAutoApplySig = sig
			applyingSelection = true
			try {
				const response = await chrome.runtime.sendMessage({
					type: 'applyPageSelection',
					tabId,
				})
				if (response && response.ok === false) {
					showError(response.code ?? 'STORAGE_ERROR')
				}
				await refresh()
				return
			} finally {
				applyingSelection = false
			}
		}
		const result = snap.draft?.result
		if (result && result.seen === false && isTerminal(result.state) && seenSent !== result.runId) {
			seenSent = result.runId
			await chrome.runtime.sendMessage({ type: 'setResultSeen', tabId, runId: result.runId })
		}
		const ids = draftImageIds(snap.draft)
		if (ids.length > 0) {
			const nextMap: Record<string, string> = {}
			await Promise.all(
				ids.map(async (id) => {
					const dataUrl = await readMediaDataUrl(id)
					if (dataUrl) nextMap[id] = dataUrl
				}),
			)
			// Only commit if the draft still references the same images.
			if (draftImageIds(snapshot?.draft).join(',') === ids.join(',')) mediaById = nextMap
		} else {
			mediaById = {}
		}
		const ctxIds = contextImageIds(snap.draft)
		if (ctxIds.length > 0) {
			const nextCtxMap: Record<string, string> = {}
			await Promise.all(
				ctxIds.map(async (id) => {
					const dataUrl = await readMediaDataUrl(id)
					if (dataUrl) nextCtxMap[id] = dataUrl
				}),
			)
			if (contextImageIds(snapshot?.draft).join(',') === ctxIds.join(',')) {
				contextMediaById = nextCtxMap
			}
		} else {
			contextMediaById = {}
		}
	}

	function isSlotEmpty(snap: Snapshot): boolean {
		const draft = snap.draft
		if (!draft) return true
		const hasText =
			(draft.input.text ?? '').trim().length > 0 || (draft.manualText ?? '').trim().length > 0
		const hasMedia = Boolean(draft.input.mediaId || draft.input.videoUrl)
		const hasResult = Boolean(draft.result)
		const hasContext =
			draft.context.enabled &&
			(draft.context.text.trim().length > 0 || contextImageIds(draft).length > 0)
		return !hasText && !hasMedia && !hasResult && !hasContext
	}

	function isTerminal(state: string): boolean {
		return (
			state === 'FINISHED' || state === 'ERROR' || state === 'CANCELLED' || state === 'INTERRUPTED'
		)
	}

	function readMediaDataUrl(id: string): Promise<string | null> {
		return new Promise((resolve) => {
			const request = indexedDB.open('fact-spreader-media', 1)
			request.onerror = () => resolve(null)
			request.onsuccess = () => {
				const db = request.result
				try {
					const get = db.transaction('media').objectStore('media').get(id)
					get.onsuccess = () => {
						resolve((get.result as { dataUrl?: string } | undefined)?.dataUrl ?? null)
						db.close()
					}
					get.onerror = () => resolve(null)
				} catch {
					resolve(null)
				}
			}
		})
	}

	async function flushText(): Promise<void> {
		if (saveTimer) {
			clearTimeout(saveTimer)
			saveTimer = null
		}
		if (tabId === null) return
		syncedText = text
		await chrome.runtime.sendMessage({
			type: 'updateDraft',
			tabId,
			patch: textPatch(text),
		})
	}

	function onInput(): void {
		if (tabId === null) return
		if (saveTimer) clearTimeout(saveTimer)
		saveTimer = setTimeout(() => {
			saveTimer = null
			void flushText()
		}, 250)
	}

	async function flushContext(): Promise<void> {
		if (contextSaveTimer) {
			clearTimeout(contextSaveTimer)
			contextSaveTimer = null
		}
		if (tabId === null) return
		syncedContext = contextText
		const hasCtxImages = contextImageIds(snapshot?.draft).length > 0
		await chrome.runtime.sendMessage({
			type: 'updateDraft',
			tabId,
			patch: {
				context: {
					text: contextText,
					enabled: contextText.trim().length > 0 || hasCtxImages,
				},
			},
		})
	}

	function onContextInput(): void {
		if (tabId === null) return
		if (contextSaveTimer) clearTimeout(contextSaveTimer)
		contextSaveTimer = setTimeout(() => {
			contextSaveTimer = null
			void flushContext()
		}, 250)
	}

	async function setActiveInput(mode: ActiveInput): Promise<void> {
		if (tabId === null || isActiveHere) return
		if (saveTimer || text !== syncedText) await flushText()
		const draft = snapshot?.draft
		const patch: { activeInput: ActiveInput; manualText?: string } = { activeInput: mode }
		if (mode === 'manual' && draft && draft.manualText === undefined) {
			patch.manualText = draftHasImages(draft) ? '' : (draft.input.text ?? '')
		}
		const response = await chrome.runtime.sendMessage({
			type: 'updateDraft',
			tabId,
			patch,
		})
		if (!response?.ok) showError(response?.code ?? 'STORAGE_ERROR')
		await refresh()
	}

	async function requestStart(): Promise<void> {
		if (starting || tabId === null) return
		const active = snapshot?.activeRun
		if (active) {
			showRunConflict = true
			return
		}
		await start()
	}

	async function start(): Promise<void> {
		if (tabId === null || starting) return
		starting = true
		try {
			notice = ''
			if (saveTimer || text !== syncedText) await flushText()
			if (contextSaveTimer || contextText !== syncedContext) await flushContext()
			const response = await chrome.runtime.sendMessage({ type: 'startRun', tabId })
			if (!response?.ok) {
				if (response?.code === 'RUN_ACTIVE') showRunConflict = true
				else showError(response?.code ?? 'STORAGE_ERROR')
			} else {
				showRunConflict = false
			}
			await refresh()
		} finally {
			starting = false
		}
	}

	async function cancel(): Promise<void> {
		const runId = snapshot?.activeRun?.runId
		if (!runId) return
		const response = await chrome.runtime.sendMessage({ type: 'cancelRun', runId })
		if (!response?.ok) showError(response?.code ?? 'RUN_NOT_FOUND')
		await refresh()
	}

	async function setThinking(enabled: boolean): Promise<void> {
		if (tabId === null || isActiveHere) return
		const response = await chrome.runtime.sendMessage({
			type: 'updateDraft',
			tabId,
			patch: { thinking: enabled },
		})
		if (!response?.ok) showError(response?.code ?? 'STORAGE_ERROR')
		await refresh()
	}

	async function setRole(roleId: string): Promise<void> {
		const defaults = snapshot?.settings.defaults
		if (!defaults || !roleId || roleId === defaults.roleId) return
		const response = await chrome.runtime.sendMessage({
			type: 'saveSettings',
			key: 'defaults',
			value: toPlainValue({ ...defaults, roleId }),
		})
		if (!response?.ok) showError(response?.code ?? 'STORAGE_ERROR')
		await refresh()
	}

	let wordCount = $state(50)
	let wordCountDirty = false

	async function saveWordCount(): Promise<void> {
		const defaults = snapshot?.settings.defaults
		if (!defaults || wordCount === defaults.wordCount) {
			wordCountDirty = false
			return
		}
		const response = await chrome.runtime.sendMessage({
			type: 'saveSettings',
			key: 'defaults',
			value: toPlainValue({ ...defaults, wordCount }),
		})
		wordCountDirty = false
		if (!response?.ok) showError(response?.code ?? 'STORAGE_ERROR')
		await refresh()
	}

	async function reset(): Promise<void> {
		if (tabId === null) return
		if (saveTimer) {
			clearTimeout(saveTimer)
			saveTimer = null
		}
		if (contextSaveTimer) {
			clearTimeout(contextSaveTimer)
			contextSaveTimer = null
		}
		const response = await chrome.runtime.sendMessage({ type: 'resetDraft', tabId })
		if (!response?.ok) showError(response?.code ?? 'STORAGE_ERROR')
		await refresh()
		text = ''
		syncedText = ''
		contextText = ''
		syncedContext = ''
	}

	let copied = $state(false)

	async function copyResult(): Promise<void> {
		if (!result) return
		try {
			await navigator.clipboard.writeText(result.text)
			copied = true
			setTimeout(() => (copied = false), 1500)
		} catch {
			showError('STORAGE_ERROR')
		}
	}

	async function openOptions(): Promise<void> {
		await chrome.runtime.openOptionsPage()
	}

	async function resolvePending(decision: 'accept' | 'discard' | 'append'): Promise<void> {
		const pending = snapshot?.pending?.[0]
		if (!pending || tabId === null) return
		await chrome.runtime.sendMessage({
			type: 'resolvePending',
			tabId,
			pendingId: pending.id,
			decision,
		})
		await refresh()
	}

	async function acceptSelection(): Promise<void> {
		if (tabId === null || isActiveHere) return
		const response = await chrome.runtime.sendMessage({ type: 'applyPageSelection', tabId })
		if (!response?.ok) showError(response?.code ?? 'STORAGE_ERROR')
		await refresh()
	}

	async function removeContextImage(id: string): Promise<void> {
		if (tabId === null || isActiveHere) return
		const remaining = contextImageIds(snapshot?.draft).filter((item) => item !== id)
		const response = await chrome.runtime.sendMessage({
			type: 'updateDraft',
			tabId,
			patch: {
				context: {
					mediaIds: remaining,
					enabled: contextText.trim().length > 0 || remaining.length > 0,
				},
			},
		})
		if (!response?.ok) showError(response?.code ?? 'STORAGE_ERROR')
		await refresh()
	}

	async function confirmRunCancel(): Promise<void> {
		const active = snapshot?.activeRun
		if (!active) return
		showRunConflict = false
		await chrome.runtime.sendMessage({ type: 'cancelRun', runId: active.runId })
		await start()
	}

	async function viewRunningTab(): Promise<void> {
		const active = snapshot?.activeRun
		showRunConflict = false
		if (!active) return
		if (active.tabId === tabId) return
		try {
			await chrome.tabs.update(active.tabId, { active: true })
			await chrome.windows.update((await chrome.tabs.get(active.tabId)).windowId, { focused: true })
		} catch {
			showError('NO_TAB')
		}
	}

	onMount(() => {
		void (async () => {
			const param = new URLSearchParams(location.search).get('tabId')
			if (param) {
				tabId = Number(param)
			} else {
				try {
					const tabs = await chrome.tabs.query({ active: true, currentWindow: true })
					tabId = tabs[0]?.id ?? null
				} catch {
					tabId = null
				}
			}
			if (tabId === null) showError('NO_TAB')
			await refresh()
		})()
		const listener = () => {
			void refresh()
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

	const result = $derived(snapshot?.draft?.result)
	const active = $derived(snapshot?.activeRun ?? null)
	const isActiveHere = $derived(active !== null && active.tabId === tabId)
	const isRunning = $derived(
		result !== undefined &&
			['LOADING', 'FETCHING_RAG', 'THINKING', 'STREAMING'].includes(result.state),
	)
	const pending = $derived(snapshot?.pending?.[0] ?? null)
	const selection = $derived(snapshot?.capture.selection ?? null)
	const slotEmpty = $derived(snapshot !== null && isSlotEmpty(snapshot))
	const selectionApplied = $derived.by(() => {
		const sel = snapshot?.capture.selection
		const draft = snapshot?.draft
		if (!sel || !draft) return false
		const textEqual = (sel.text ?? '').trim() === (draft.input.text ?? '').trim()
		const imageCount = sel.imageSrcs?.length ?? 0
		return textEqual && imageCount === draftImageIds(draft).length
	})
	const showSelectionOffer = $derived(Boolean(selection && !slotEmpty && !selectionApplied))
	const thinking = $derived(snapshot?.draft?.thinking === true)
	const roleOptions = $derived.by(() => {
		const roles = snapshot?.settings.roles
		return [...new Set(allRoles(roles ?? { custom: [], overrides: {} }).map((role) => role.id))]
	})
	const selectedRoleId = $derived(
		roleOptions.includes(snapshot?.settings.defaults.roleId ?? '')
			? (snapshot?.settings.defaults.roleId ?? DEFAULT_ROLE_ID)
			: (roleOptions[0] ?? DEFAULT_ROLE_ID),
	)
	const contextWordCount = $derived(contextText.trim() ? contextText.trim().split(/\s+/).length : 0)
	const contextIds = $derived(contextImageIds(snapshot?.draft))
	const contextSummaryMeta = $derived.by(() => {
		const parts: string[] = []
		if (contextWordCount > 0) parts.push(t('popup.wordsCount', { count: contextWordCount }))
		if (contextIds.length > 0)
			parts.push(t('popup.contextImagesCount', { count: contextIds.length }))
		return parts.length > 0 ? parts.join(' · ') : t('popup.contextEmpty')
	})
	let lastContextImageCount = -1
	$effect(() => {
		const count = contextIds.length
		if (count !== lastContextImageCount) {
			if (count > 0 && (lastContextImageCount === -1 || count > lastContextImageCount)) {
				contextOpen = true
			}
			lastContextImageCount = count
		}
	})
	const settingsWordCount = $derived(
		Math.min(200, Math.max(10, Math.round(snapshot?.settings.defaults.wordCount ?? 50))),
	)
	$effect(() => {
		if (!wordCountDirty) wordCount = settingsWordCount
	})
	const hasImages = $derived(draftHasImages(snapshot?.draft))
	const hasPageSelection = $derived(draftHasPageSelection(snapshot?.draft))
	const hasInputContent = $derived(text.trim().length > 0 || hasPageSelection)
	const draftText = $derived(snapshot?.draft?.input.text ?? '')
	const activeMode = $derived<ActiveInput>(
		!hasPageSelection
			? 'manual'
			: snapshot?.draft?.activeInput === 'manual'
				? 'manual'
				: snapshot?.draft?.activeInput === 'selection'
					? 'selection'
					: hasImages
						? 'selection'
						: 'manual',
	)
	const displayParts = $derived.by(() => {
		const draft = snapshot?.draft
		if (!draft) return [] as { type: 'text' | 'image'; value: string }[]
		const out: { type: 'text' | 'image'; value: string }[] = []
		if (draft.input.parts?.length) {
			for (const part of draft.input.parts) {
				if (part.type === 'text') {
					if (part.text.trim()) out.push({ type: 'text', value: part.text })
				} else if (mediaById[part.mediaId]) {
					out.push({ type: 'image', value: mediaById[part.mediaId] })
				}
			}
			return out
		}
		for (const id of draftImageIds(draft)) {
			if (mediaById[id]) out.push({ type: 'image', value: mediaById[id] })
		}
		if (draftText) out.push({ type: 'text', value: draftText })
		return out
	})
	const selectedEndpoint = $derived.by(() => {
		const ep = snapshot?.settings?.endpoints
		if (!ep) return null
		return (
			ep.list.find((e) => e.id === ep.selectedId) ??
			ep.list.find((e) => e.id === ep.lastUsedId) ??
			null
		)
	})
	const canProcessImages = $derived(selectedEndpoint ? selectedEndpoint.canProcessImages : true)
	const imageSkipped = $derived(
		hasImages && activeMode === 'selection' && !canProcessImages && draftText.trim().length > 0,
	)
	const contextImagesSkipped = $derived(contextIds.length > 0 && !canProcessImages)
	let resultSection = $state<HTMLElement>()
	let runScrollReady = false
	let lastSeenRunId = ''

	function scrollToResult(): void {
		if (!resultSection) return
		const top = resultSection.getBoundingClientRect().top + window.scrollY - 8
		window.scrollTo({ top: Math.max(0, top), behavior: 'auto' })
	}

	$effect(() => {
		const runId = result?.runId ?? ''
		if (!runScrollReady) {
			// Only arm once the initial snapshot (not the pre-load undefined state) is here.
			if (snapshot !== null) {
				runScrollReady = true
				lastSeenRunId = runId
			}
			return
		}
		if (!runId || runId === lastSeenRunId) return
		lastSeenRunId = runId
		void tick().then(() => {
			scrollToResult()
			requestAnimationFrame(() => scrollToResult())
		})
	})
	let thinkingOpen = $state(false)
	let lastThinkingPhase = ''

	// Open the reasoning area while thinking streams; collapse it automatically
	// once the answer starts or the run ends. The user can toggle it at any time.
	$effect(() => {
		const runId = result?.runId ?? ''
		const st = result?.state ?? ''
		const phase =
			!st || st === 'FINISHED' || st === 'ERROR' || st === 'CANCELLED' || st === 'INTERRUPTED'
				? 'done'
				: st === 'STREAMING'
					? 'answer'
					: 'thinking'
		const key = runId + ':' + phase
		if (key !== lastThinkingPhase) {
			lastThinkingPhase = key
			thinkingOpen = phase === 'thinking'
		}
	})
</script>

{#key uiLocale}
	<div class="fs-popup">
		<header class="fs-popup-header">
			<div class="fs-brand">
				<img src="/brand/Fact-Spreader_Logo_RGB-Haken.svg" alt="" />
				<span>Fact Spreader</span>
			</div>
			<Button variant="link" testid="popup-options-btn" onclick={() => void openOptions()}
				>{t('ui.settings')}</Button
			>
		</header>

		<main class="fs-popup-main">
			{#if notice}
				{#if noticeInfo}
					<p class="fs-info" role="status" data-testid="popup-notice">{notice}</p>
				{:else}
					<p class="fs-error" role="alert">{t('error.' + notice)}</p>
				{/if}
			{/if}

			{#if snapshot?.captureError}
				<p class="fs-error" role="alert" data-testid="capture-error">
					{t('error.' + snapshot.captureError)}
				</p>
			{/if}

			{#if active && active.tabId !== tabId}
				<section class="fs-card" data-testid="other-tab-banner">
					<p>{t('popup.running')}</p>
					<div style="display:flex;gap:8px;flex-wrap:wrap">
						<Button
							variant="secondary"
							testid="other-tab-view"
							onclick={() => void viewRunningTab()}>{t('conflict.goToTab')}</Button
						>
						<Button variant="secondary" testid="other-tab-cancel" onclick={() => void cancel()}
							>{t('common.cancel')}</Button
						>
					</div>
				</section>
			{/if}

			{#if pending}
				<ConflictDialog
					{pending}
					onaccept={() => void resolvePending('accept')}
					ondiscard={() => void resolvePending('discard')}
					onappend={pending.role === 'context' ? () => void resolvePending('append') : undefined}
				/>
			{/if}

			{#if showRunConflict && active}
				<Dialog
					open={true}
					title={t('conflict.runTitle')}
					testid="run-conflict-dialog"
					onclose={() => (showRunConflict = false)}
				>
					<div style="display:flex;gap:8px;flex-wrap:wrap">
						<Button
							variant="danger"
							testid="run-conflict-restart"
							onclick={() => void confirmRunCancel()}>{t('conflict.runRestart')}</Button
						>
						<Button
							variant="secondary"
							testid="run-conflict-view"
							onclick={() => void viewRunningTab()}>{t('conflict.runView')}</Button
						>
						<Button
							variant="ghost"
							testid="run-conflict-cancel"
							onclick={() => (showRunConflict = false)}>{t('common.cancel')}</Button
						>
					</div>
				</Dialog>
			{/if}

			{#if showSelectionOffer && selection}
				<div class="fs-card fs-selection-offer" data-testid="selection-offer-box">
					<span class="fs-muted fs-selection-offer-text">
						{#if selection.text.trim()}{t('selection.preview', {
								text: selection.text.trim().slice(0, 80),
							})}{/if}
						{#if selection.imageSrcs?.length}
							{#if selection.text.trim()}<br />{/if}{t('selection.imagesCount', {
								count: selection.imageSrcs.length,
							})}
						{/if}
					</span>
					<Button
						variant="secondary"
						testid="use-selection-btn"
						disabled={isActiveHere}
						onclick={() => void acceptSelection()}>{t('selection.takeOver')}</Button
					>
				</div>
			{/if}

			{#if snapshot?.draft?.input?.sourceUrl}
				<SourceLine sourceUrl={snapshot.draft.input.sourceUrl} />
			{/if}

			{#if hasPageSelection}
				<div class="fs-switch-row" data-testid="popup-mode-switch">
					<button
						type="button"
						class={activeMode === 'selection' ? 'fs-switch-label active' : 'fs-switch-label'}
						aria-pressed={activeMode === 'selection'}
						disabled={isActiveHere}
						data-testid="popup-mode-page"
						onclick={() => void setActiveInput('selection')}>{t('popup.modePage')}</button
					>
					<button
						type="button"
						role="switch"
						aria-checked={activeMode === 'manual'}
						aria-label={t('popup.modePage') + ' / ' + t('popup.modeManual')}
						class={activeMode === 'manual' ? 'fs-switch-track on' : 'fs-switch-track'}
						disabled={isActiveHere}
						data-testid="popup-mode-toggle"
						onclick={() => void setActiveInput(activeMode === 'selection' ? 'manual' : 'selection')}
					>
						<span class="fs-switch-thumb"></span>
					</button>
					<button
						type="button"
						class={activeMode === 'manual' ? 'fs-switch-label active' : 'fs-switch-label'}
						aria-pressed={activeMode === 'manual'}
						disabled={isActiveHere}
						data-testid="popup-mode-manual"
						onclick={() => void setActiveInput('manual')}>{t('popup.modeManual')}</button
					>
				</div>
			{/if}

			{#if activeMode === 'selection' && hasPageSelection}
				<section class="fs-card fs-page-selection" data-testid="popup-page-selection">
					<h2 class="fs-page-title">{t('popup.pageSelectionTitle')}</h2>
					<div class="fs-ordered-parts" data-testid="popup-selection-content">
						{#each displayParts as part, i (i)}
							{#if part.type === 'text'}
								<p class="fs-page-text" data-testid="popup-page-text">{part.value}</p>
							{:else}
								<div class="fs-part-img" data-testid="popup-media-preview">
									<img src={part.value} alt={t('media.imageAlt')} />
								</div>
							{/if}
						{/each}
					</div>
					{#if imageSkipped}
						<p class="fs-image-skipped" data-testid="popup-image-skipped">
							{t('popup.imageSkipped')}
						</p>
					{:else}
						<p class="fs-muted" data-testid="popup-send-info">
							{hasImages
								? draftText.trim()
									? t('popup.sendBoth')
									: t('popup.sendImageOnly')
								: t('popup.sendTextOnly')}
						</p>
					{/if}
				</section>
			{:else}
				{#if snapshot?.draft?.input.kind === 'video'}
					<MediaPreview kind="video" />
				{/if}
				<Textarea
					label={hasImages ? t('popup.manualInputLabel') : t('popup.inputLabel')}
					testid="popup-input"
					bind:value={text}
					disabled={isActiveHere}
					oninput={onInput}
					placeholder={t('popup.placeholder')}
					hint={hasImages ? t('popup.sendManualOnly') : ''}
				/>
			{/if}

			<details
				class="fs-context-details"
				bind:open={contextOpen}
				data-testid="popup-context-details"
			>
				<summary class="fs-context-summary">
					<span class="fs-context-summary-label">{t('popup.contextLabel')}</span>
					<span class="fs-muted" data-testid="popup-context-count">{contextSummaryMeta}</span>
				</summary>
				<div class="fs-context-body">
					<Textarea
						ariaLabel={t('popup.contextLabel')}
						testid="popup-context"
						bind:value={contextText}
						disabled={isActiveHere}
						oninput={onContextInput}
						placeholder={t('popup.contextPlaceholder')}
						rows={2}
					/>
					{#if contextIds.length > 0}
						<div class="fs-context-images" data-testid="popup-context-images">
							{#each contextIds as id (id)}
								<div class="fs-context-image-item" data-testid="popup-context-image">
									{#if contextMediaById[id]}
										<img src={contextMediaById[id]} alt={t('media.imageAlt')} />
									{/if}
									<button
										type="button"
										class="fs-context-image-remove"
										aria-label={t('common.remove')}
										title={t('common.remove')}
										disabled={isActiveHere}
										data-testid="popup-context-image-remove"
										onclick={() => void removeContextImage(id)}>×</button
									>
								</div>
							{/each}
						</div>
					{/if}
					{#if contextImagesSkipped}
						<p class="fs-image-skipped" data-testid="popup-context-image-skipped">
							{t('popup.contextImageSkipped')}
						</p>
					{/if}
				</div>
			</details>

			<label class={isActiveHere ? 'fs-thinking-toggle disabled' : 'fs-thinking-toggle'}>
				<input
					type="checkbox"
					data-testid="popup-thinking-toggle"
					checked={thinking}
					disabled={isActiveHere}
					onchange={(event) => void setThinking(event.currentTarget.checked)}
				/>
				<span>{t('popup.thinking')}</span>
			</label>

			<div class={isActiveHere ? 'fs-role-field disabled' : 'fs-role-field'}>
				<label for="popup-role-select">{t('popup.roleLabel')}</label>
				<select
					id="popup-role-select"
					class="fs-role-select"
					data-testid="popup-role-select"
					value={selectedRoleId}
					disabled={isActiveHere}
					onchange={(event) => void setRole(event.currentTarget.value)}
				>
					{#each roleOptions as id (id)}
						<option value={id}>{id}</option>
					{/each}
				</select>
			</div>

			<div class={isActiveHere ? 'fs-wordcount disabled' : 'fs-wordcount'}>
				<div class="fs-wordcount-head">
					<label class="fs-wordcount-label" for="popup-word-count">{t('popup.answerLength')}</label>
					<span class="fs-wordcount-value" data-testid="popup-word-count-value"
						>{t('popup.wordsCount', { count: wordCount })}</span
					>
				</div>
				<input
					id="popup-word-count"
					class="fs-wordcount-slider"
					data-testid="popup-word-count-slider"
					type="range"
					min="10"
					max="200"
					step="1"
					value={wordCount}
					disabled={isActiveHere}
					oninput={(event) => {
						wordCountDirty = true
						wordCount = Number(event.currentTarget.value)
					}}
					onchange={() => void saveWordCount()}
				/>
			</div>

			{#if !isActiveHere}
				<div class="fs-popup-actions">
					{#if !hasInputContent}
						<p class="fs-muted fs-empty-hint" data-testid="popup-empty-hint">
							{t('popup.emptyHint')}
						</p>
					{:else}
						<Button testid="popup-check-btn" disabled={starting} onclick={() => void requestStart()}
							>{t('popup.check')}</Button
						>
						<Button variant="ghost" testid="popup-reset-btn" onclick={() => void reset()}
							>{t('common.reset')}</Button
						>
					{/if}
				</div>
			{/if}

			{#if isActiveHere && !result}
				<div class="fs-popup-actions">
					<Button variant="secondary" testid="popup-cancel-btn" onclick={() => void cancel()}
						>{t('common.cancel')}</Button
					>
				</div>
			{/if}

			{#if result}
				<section aria-label={t('popup.result')} bind:this={resultSection}>
					<p class="fs-muted fs-status-meta">
						{result.endpointTitle} · {result.model} · {result.roleName}
					</p>
					<div class="fs-popup-statusrow">
						<StatusBadge
							text={t('state.' + result.state)}
							tone={result.state === 'ERROR' ? 'error' : 'neutral'}
						/>
						{#if isActiveHere}
							<div class="fs-status-cancel">
								<Button variant="secondary" testid="popup-cancel-btn" onclick={() => void cancel()}
									>{t('common.cancel')}</Button
								>
							</div>
						{/if}
					</div>
					{#if isRunning}<Progress label={t('popup.running')} />{/if}
					{#if result.error}
						<p class="fs-error" role="alert">
							{t('error.' + result.error.code)}{result.error.detail
								? ': ' + result.error.detail
								: ''}
						</p>
					{/if}
					{#if result.reasoning}
						<details
							class="fs-thinking-details"
							bind:open={thinkingOpen}
							data-testid="popup-thinking-details"
						>
							<summary>{t('popup.thinkingHistory')}</summary>
							<div class="fs-reasoning" data-testid="popup-reasoning">{result.reasoning}</div>
						</details>
					{/if}
					<article class="fs-result" data-testid="popup-result">{result.text}</article>
					{#if result.warnings.length > 0}
						<ul class="fs-muted">
							{#each result.warnings as warning}<li>{warning}</li>{/each}
						</ul>
					{/if}
					{#if result.text}
						<div class="fs-copy-row">
							<Button variant="ghost" testid="result-copy-btn" onclick={() => void copyResult()}
								>{copied ? '✓' : t('common.copy')}</Button
							>
						</div>
					{/if}
				</section>
			{:else}
				<p class="fs-muted">{t('popup.noResult')}</p>
			{/if}
		</main>
	</div>
{/key}

<style>
	.fs-popup {
		padding: 16px;
	}
	.fs-popup-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 12px;
	}
	.fs-popup-main {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.fs-popup-actions {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
		justify-content: center;
	}
	.fs-copy-row {
		display: flex;
		justify-content: center;
		margin-top: 12px;
	}
	.fs-status-cancel {
		margin-left: auto;
		flex-shrink: 0;
	}
	.fs-empty-hint {
		margin: 0;
		font-size: 13px;
	}
	.fs-thinking-toggle {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 14px;
		cursor: pointer;
	}
	.fs-thinking-toggle.disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
	.fs-context-summary {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 14px;
		cursor: pointer;
		list-style: none;
	}
	.fs-context-summary::-webkit-details-marker {
		display: none;
	}
	.fs-context-summary::before {
		content: '▸';
		color: var(--text-secondary);
	}
	.fs-context-details[open] .fs-context-summary::before {
		content: '▾';
	}
	.fs-context-summary-label {
		flex: 1;
	}
	.fs-context-body {
		margin-top: 6px;
	}
	.fs-context-images {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 8px;
	}
	.fs-context-image-item {
		position: relative;
		width: 96px;
		height: 72px;
	}
	.fs-context-image-item img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		border-radius: 5px;
		border: 1px solid var(--border);
	}
	.fs-context-image-remove {
		position: absolute;
		top: -6px;
		right: -6px;
		width: 20px;
		height: 20px;
		border-radius: 50%;
		border: 1px solid var(--border);
		background: var(--surface-raised);
		color: var(--text);
		font-size: 14px;
		line-height: 1;
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 0;
	}
	.fs-context-image-remove:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
	.fs-wordcount {
		display: flex;
		flex-direction: column;
		gap: 4px;
	}
	.fs-wordcount.disabled {
		opacity: 0.55;
	}
	.fs-role-field {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		font-size: 14px;
	}
	.fs-role-field.disabled {
		opacity: 0.55;
	}
	.fs-role-select {
		flex: 1;
		max-width: 200px;
		min-height: 34px;
		padding: 4px 8px;
		border: 1px solid var(--border);
		border-radius: 6px;
		background: var(--surface-raised);
		color: var(--text);
		font-size: 14px;
	}
	.fs-wordcount-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		font-size: 14px;
	}
	.fs-wordcount-label {
		cursor: pointer;
	}
	.fs-wordcount-value {
		font-weight: 600;
	}
	.fs-wordcount-slider {
		width: 100%;
		margin: 0;
		accent-color: var(--accent);
	}
	.fs-wordcount-slider:disabled {
		cursor: not-allowed;
	}
	.fs-switch-label:disabled,
	.fs-switch-track:disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
	.fs-page-selection {
		display: flex;
		flex-direction: column;
		gap: 8px;
		border: 0;
		background: #fff;
		box-shadow: none;
	}
	.fs-page-title {
		margin: 0;
		font-size: 14px;
		font-weight: 600;
	}
	.fs-ordered-parts {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.fs-part-img img {
		max-width: 100%;
		max-height: 160px;
		border-radius: 5px;
		border: 1px solid var(--border);
		object-fit: contain;
	}
	.fs-page-text {
		margin: 0;
		padding: 6px 10px;
		border-left: 3px solid var(--border);
		color: var(--text-secondary);
		font-size: 13px;
		white-space: pre-wrap;
		max-height: 140px;
		overflow-y: auto;
	}
	.fs-image-skipped {
		margin: 0;
		font-size: 13px;
		color: #b45309;
	}
	.fs-selection-offer {
		display: flex;
		gap: 12px;
		align-items: center;
		justify-content: space-between;
	}
	.fs-selection-offer-text {
		flex: 1 1 auto;
		min-width: 0;
		overflow-wrap: break-word;
	}
	.fs-selection-offer :global(.fs-btn) {
		flex-shrink: 0;
		min-width: 132px;
		max-width: 45%;
		white-space: normal;
		overflow-wrap: normal;
		word-break: normal;
		text-align: center;
	}
	.fs-switch-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}
	.fs-switch-label {
		background: none;
		border: none;
		padding: 2px 0;
		font-size: 14px;
		cursor: pointer;
		color: var(--text-secondary);
	}
	.fs-switch-label.active {
		font-weight: 600;
		color: var(--text);
	}
	.fs-switch-track {
		position: relative;
		flex-shrink: 0;
		width: 44px;
		height: 24px;
		border-radius: 999px;
		border: 1px solid var(--border);
		background: var(--text-secondary);
		padding: 0;
		cursor: pointer;
	}
	.fs-switch-track.on {
		background: var(--accent);
		border-color: var(--accent);
	}
	.fs-switch-thumb {
		position: absolute;
		top: 2px;
		left: 2px;
		width: 18px;
		height: 18px;
		border-radius: 50%;
		background: #fff;
		transition: transform 0.15s ease;
	}
	.fs-switch-track.on .fs-switch-thumb {
		transform: translateX(20px);
	}
	.fs-popup-statusrow {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-bottom: 8px;
	}
	.fs-status-meta {
		margin: 0 0 6px;
		font-size: 13px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.fs-result {
		margin-top: 8px;
	}
	.fs-reasoning {
		margin-top: 6px;
		padding: 8px 10px;
		border-left: 3px solid var(--border);
		color: var(--text-secondary);
		font-size: 12px;
		white-space: pre-wrap;
		max-height: 160px;
		overflow-y: auto;
	}
	.fs-thinking-details summary {
		cursor: pointer;
		font-size: 12px;
		color: var(--text-secondary);
	}
</style>
