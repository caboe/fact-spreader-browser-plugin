<script lang="ts">
	import { onMount } from 'svelte'
	import Button from '../primitives/Button.svelte'
	import Textarea from '../primitives/Textarea.svelte'
	import StatusBadge from '../primitives/StatusBadge.svelte'
	import Progress from '../primitives/Progress.svelte'
	import SourceLine from './SourceLine.svelte'
	import MediaPreview from './MediaPreview.svelte'
	import ConflictDialog from './ConflictDialog.svelte'
	import type { Snapshot } from '../../model/types'
	import { t } from '../i18n'

	let snapshot = $state<Snapshot | null>(null)
	let tabId = $state<number | null>(null)
	let text = $state('')
	let syncedText = $state('')
	let notice = $state('')
	let noticeInfo = $state(false)
	let saveTimer: ReturnType<typeof setTimeout> | null = null
	let applyingSelection = false
	let showRunConflict = $state(false)
	let mediaSrc = $state<string | null>(null)
	let seenSent = $state('')
	let refreshSeq = 0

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
			const draftText = response.draft?.input?.text ?? ''
			if (draftText !== syncedText) {
				text = draftText
				syncedText = draftText
			}
			await afterSnapshot(snapshot)
		} else {
			showError(response?.code ?? 'STORAGE_ERROR')
		}
	}

	async function afterSnapshot(snap: Snapshot): Promise<void> {
		if (tabId === null) return
		const empty = isSlotEmpty(snap)
		if (snap.capture.selection && empty && !applyingSelection) {
			applyingSelection = true
			try {
				await chrome.runtime.sendMessage({ type: 'applyPageSelection', tabId })
			} finally {
				applyingSelection = false
			}
		}
		const result = snap.draft?.result
		if (result && result.seen === false && isTerminal(result.state) && seenSent !== result.runId) {
			seenSent = result.runId
			await chrome.runtime.sendMessage({ type: 'setResultSeen', tabId, runId: result.runId })
		}
		const input = snap.draft?.input
		if (input?.kind === 'image' && input.mediaId) {
			mediaSrc = await readMediaDataUrl(input.mediaId)
		} else {
			mediaSrc = null
		}
	}

	function isSlotEmpty(snap: Snapshot): boolean {
		const draft = snap.draft
		if (!draft) return true
		const hasText = (draft.input.text ?? '').trim().length > 0
		const hasMedia = Boolean(draft.input.mediaId || draft.input.videoUrl)
		const hasResult = Boolean(draft.result)
		const hasContext = draft.context.enabled && draft.context.text.trim().length > 0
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

	async function onInput(): Promise<void> {
		if (tabId === null) return
		if (saveTimer) clearTimeout(saveTimer)
		saveTimer = setTimeout(() => {
			void (async () => {
				syncedText = text
				await chrome.runtime.sendMessage({
					type: 'updateDraft',
					tabId,
					patch: { input: { text, edited: true, source: 'typed' } },
				})
			})()
		}, 250)
	}

	async function requestStart(): Promise<void> {
		if (tabId === null) return
		const active = snapshot?.activeRun
		if (active) {
			showRunConflict = true
			return
		}
		await start()
	}

	async function start(): Promise<void> {
		if (tabId === null) return
		notice = ''
		const response = await chrome.runtime.sendMessage({ type: 'startRun', tabId })
		if (!response?.ok) {
			if (response?.code === 'RUN_ACTIVE') showRunConflict = true
			else showError(response?.code ?? 'STORAGE_ERROR')
		}
		await refresh()
	}

	async function cancel(): Promise<void> {
		const runId = snapshot?.activeRun?.runId
		if (!runId) return
		const response = await chrome.runtime.sendMessage({ type: 'cancelRun', runId })
		if (!response?.ok) showError(response?.code ?? 'RUN_NOT_FOUND')
		await refresh()
	}

	async function setThinking(enabled: boolean): Promise<void> {
		if (tabId === null) return
		const response = await chrome.runtime.sendMessage({
			type: 'updateDraft',
			tabId,
			patch: { thinking: enabled },
		})
		if (!response?.ok) showError(response?.code ?? 'STORAGE_ERROR')
		await refresh()
	}

	async function reset(): Promise<void> {
		if (tabId === null) return
		const response = await chrome.runtime.sendMessage({ type: 'resetDraft', tabId })
		if (!response?.ok) showError(response?.code ?? 'STORAGE_ERROR')
		await refresh()
		text = ''
		syncedText = ''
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
		if (tabId === null) return
		await chrome.runtime.sendMessage({ type: 'applyPageSelection', tabId })
		await refresh()
	}

	async function pickImage(): Promise<void> {
		if (tabId === null) return
		const response = await chrome.runtime.sendMessage({ type: 'startImagePick', tabId })
		if (response?.ok === true) {
			noticeInfo = true
			notice = t('popup.pickActive')
		} else {
			showError(response?.code ?? 'NO_CONTENT_SCRIPT')
		}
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
		return () => chrome.storage.onChanged.removeListener(listener)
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
	const thinking = $derived(snapshot?.draft?.thinking === true)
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

		{#if active && active.tabId !== tabId}
			<section class="fs-card" data-testid="other-tab-banner">
				<p>{t('popup.running')}</p>
				<div style="display:flex;gap:8px;flex-wrap:wrap">
					<Button variant="secondary" testid="other-tab-view" onclick={() => void viewRunningTab()}
						>{t('conflict.goToTab')}</Button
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
			<dialog open class="fs-card" aria-label="Prüfung läuft" data-testid="run-conflict-dialog">
				<h2 style="font-size:20px">{t('conflict.runTitle')}</h2>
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
			</dialog>
		{/if}

		{#if selection && !slotEmpty}
			<div
				class="fs-card"
				style="display:flex;gap:8px;align-items:center;justify-content:space-between"
			>
				<span class="fs-muted">{t('selection.preview', { text: selection.text.slice(0, 80) })}</span
				>
				<Button
					variant="secondary"
					testid="use-selection-btn"
					onclick={() => void acceptSelection()}>{t('selection.takeOver')}</Button
				>
			</div>
		{/if}

		{#if snapshot?.draft?.input?.sourceUrl}
			<SourceLine sourceUrl={snapshot.draft.input.sourceUrl} />
		{/if}

		{#if snapshot?.draft?.input.kind === 'image'}
			<MediaPreview kind="image" src={mediaSrc} />
		{:else if snapshot?.draft?.input.kind === 'video'}
			<MediaPreview kind="video" />
		{/if}

		<Textarea
			label={t('popup.inputLabel')}
			testid="popup-input"
			bind:value={text}
			oninput={() => void onInput()}
			placeholder={t('popup.placeholder')}
		/>

		<label class="fs-thinking-toggle">
			<input
				type="checkbox"
				data-testid="popup-thinking-toggle"
				checked={thinking}
				onchange={(event) => void setThinking(event.currentTarget.checked)}
			/>
			<span>{t('popup.thinking')}</span>
		</label>

		<div class="fs-popup-actions">
			<Button testid="popup-check-btn" onclick={() => void requestStart()}
				>{t('popup.check')}</Button
			>
			{#if isActiveHere}
				<Button variant="secondary" testid="popup-cancel-btn" onclick={() => void cancel()}
					>{t('common.cancel')}</Button
				>
			{/if}
			<Button variant="ghost" testid="popup-reset-btn" onclick={() => void reset()}
				>{t('common.reset')}</Button
			>
			<Button variant="ghost" testid="popup-imagepick-btn" onclick={() => void pickImage()}
				>{t('popup.pickImage')}</Button
			>
		</div>

		{#if result}
			<section aria-label={t('popup.result')}>
				<div class="fs-popup-statusrow">
					<StatusBadge
						text={t('state.' + result.state)}
						tone={result.state === 'ERROR' ? 'error' : 'neutral'}
					/>
					<span class="fs-muted fs-status-meta">{result.endpointTitle} · {result.model}</span>
				</div>
				{#if isRunning}<Progress label={t('popup.running')} />{/if}
				{#if result.error}
					<p class="fs-error" role="alert">
						{t('error.' + result.error.code)}{result.error.detail ? ': ' + result.error.detail : ''}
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
					<Button variant="ghost" testid="result-copy-btn" onclick={() => void copyResult()}
						>{copied ? '✓' : t('common.copy')}</Button
					>
				{/if}
			</section>
		{:else}
			<p class="fs-muted">{t('popup.noResult')}</p>
		{/if}
	</main>
</div>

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
	}
	.fs-thinking-toggle {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 14px;
		cursor: pointer;
	}
	.fs-popup-statusrow {
		display: flex;
		align-items: center;
		gap: 4px 8px;
		flex-wrap: wrap;
		margin-bottom: 8px;
	}
	.fs-status-meta {
		white-space: nowrap;
		max-width: 100%;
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
