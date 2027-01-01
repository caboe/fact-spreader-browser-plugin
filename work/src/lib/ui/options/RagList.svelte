<script lang="ts">
	import { untrack } from 'svelte'
	import { t } from '../i18n'
	import { extensionOrigin, isInsecureRemoteHttpUrl } from './localAccess'
	import { toPlainValue } from '../../plain'
	import type { FsRagEndpoints, RagEndpoint, RagMode } from '../../model/types'

	const modes: RagMode[] = ['local', 'global', 'hybrid', 'naive', 'mix']

	interface TestFeedback {
		ok: boolean
		text: string
		detail?: string
		networkError?: boolean
		url: string
	}

	let {
		ragEndpoints,
		useRag,
		onsave,
	}: {
		ragEndpoints: FsRagEndpoints
		useRag: boolean
		onsave: (next: FsRagEndpoints, useRag: boolean) => Promise<boolean> | boolean
	} = $props()

	let list = $state<RagEndpoint[]>(untrack(() => JSON.parse(JSON.stringify(ragEndpoints.list))))
	let useRagEnabled = $state(untrack(() => useRag))
	let error = $state('')
	let message = $state('')
	let testingId = $state<string | null>(null)
	let testResults = $state<Record<string, TestFeedback>>({})

	const origin = extensionOrigin()

	function add(): void {
		list = [
			...list,
			{ id: crypto.randomUUID(), title: '', url: '', apiKey: '', mode: 'hybrid', top_k: 5 },
		]
	}

	function cleanEntry(entry: RagEndpoint): RagEndpoint {
		const raw = entry.top_k as unknown
		const n = typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : 5
		return {
			...entry,
			title: entry.title.trim(),
			url: entry.url.trim(),
			apiKey: entry.apiKey.trim(),
			top_k: Math.min(50, Math.max(1, n)),
		}
	}

	function cleanedList(): RagEndpoint[] {
		return list.map(cleanEntry)
	}

	async function test(entry: RagEndpoint): Promise<void> {
		const cleaned = cleanEntry(entry)
		if (!cleaned.url) return
		testingId = entry.id
		delete testResults[entry.id]
		let next: TestFeedback
		try {
			const response = await chrome.runtime.sendMessage(
				toPlainValue({
					type: 'testRagEndpoint',
					ragDraft: {
						url: cleaned.url,
						apiKey: cleaned.apiKey,
						mode: cleaned.mode,
						top_k: cleaned.top_k,
					},
				}),
			)
			if (response?.ok) {
				next = {
					ok: true,
					url: cleaned.url,
					text:
						(response.chars as number) > 0
							? t('rag.testOk', {
									ms: response.latencyMs as number,
									chars: response.chars as number,
								})
							: t('rag.testOkEmpty', { ms: response.latencyMs as number }),
					detail: (response.preview as string) || undefined,
				}
			} else {
				const code = (response?.code as string) ?? 'STORAGE_ERROR'
				next = {
					ok: false,
					url: cleaned.url,
					text: t('error.' + code),
					detail: response?.detail ? String(response.detail) : undefined,
					networkError: code === 'NETWORK',
				}
			}
		} catch {
			next = {
				ok: false,
				url: cleaned.url,
				text: t('error.NETWORK'),
				networkError: true,
			}
		} finally {
			if (testingId === entry.id) testingId = null
		}
		testResults[entry.id] = next
	}

	async function save(): Promise<void> {
		error = ''
		message = ''
		const cleaned = cleanedList()
		const titles = cleaned.map((entry) => entry.title)
		if (titles.some((title) => !title)) {
			error = 'error.EMPTY_INPUT'
			return
		}
		if (new Set(titles).size !== titles.length) {
			error = 'rag.duplicate'
			return
		}
		if (
			cleaned.some((entry) => isInsecureRemoteHttpUrl(entry.url)) &&
			!confirm(t('endpoint.insecureHttpConfirm'))
		) {
			return
		}
		if (
			await onsave({ list: JSON.parse(JSON.stringify(cleaned)) as RagEndpoint[] }, useRagEnabled)
		) {
			list = cleaned
			message = t('common.saved')
		}
	}

	async function remove(index: number): Promise<void> {
		if (!confirm(t('rag.deleteConfirm'))) return
		error = ''
		message = ''
		const previous = list
		const nextList = list.filter((_, i) => i !== index)
		list = nextList
		const ok = await onsave(
			{ list: JSON.parse(JSON.stringify(nextList)) as RagEndpoint[] },
			useRagEnabled,
		)
		if (!ok) list = previous
	}
</script>

<div class="fs-rag-stack" data-testid="rag-list">
	<div>
		<label class="fs-check">
			<input type="checkbox" data-testid="rag-enabled" bind:checked={useRagEnabled} />
			{t('rag.useEnabled')}
		</label>
		<p class="fs-muted">{t('rag.useHint')}</p>
	</div>
	{#if list.length === 0}<p class="fs-muted">{t('rag.empty')}</p>{/if}
	{#each list as entry, index (entry.id)}
		<article class="fs-card" data-testid="rag-card">
			<div class="fs-field">
				<label class="fs-label" for={'rag-title-' + index}>{t('endpoint.title')}</label>
				<input class="fs-input" id={'rag-title-' + index} bind:value={entry.title} />
			</div>
			<div class="fs-field">
				<label class="fs-label" for={'rag-url-' + index}>{t('endpoint.url')}</label>
				<input
					class="fs-input"
					id={'rag-url-' + index}
					type="url"
					placeholder="http://localhost:9621/query"
					bind:value={entry.url}
				/>
				<p class="fs-muted">{t('rag.urlHint')}</p>
			</div>
			<div class="fs-field">
				<label class="fs-label" for={'rag-key-' + index}>{t('endpoint.apiKey')}</label>
				<input
					class="fs-input"
					id={'rag-key-' + index}
					type="password"
					autocomplete="off"
					bind:value={entry.apiKey}
				/>
			</div>
			<div class="fs-inline-actions">
				<div>
					<label class="fs-label" for={'rag-mode-' + index}>{t('rag.mode')}</label>
					<select class="fs-select" id={'rag-mode-' + index} bind:value={entry.mode}>
						{#each modes as mode (mode)}
							<option value={mode}>{mode}</option>
						{/each}
					</select>
				</div>
				<div>
					<label class="fs-label" for={'rag-topk-' + index}>{t('rag.topK')}</label>
					<input
						class="fs-input"
						id={'rag-topk-' + index}
						type="number"
						min="1"
						max="50"
						bind:value={entry.top_k}
					/>
				</div>
			</div>
			<div class="fs-inline-actions" style="margin-bottom:0">
				<button
					class="fs-btn fs-btn-secondary"
					type="button"
					data-testid="rag-test"
					disabled={testingId !== null || !entry.url.trim()}
					onclick={() => void test(entry)}
					>{testingId === entry.id ? t('endpoint.testRunning') : t('rag.test')}</button
				>
				<button class="fs-btn fs-btn-ghost" type="button" onclick={() => void remove(index)}
					>{t('common.delete')}</button
				>
			</div>
			{#if testResults[entry.id] && testResults[entry.id].url === entry.url.trim()}
				{@const result = testResults[entry.id]}
				<p
					class={result.ok ? 'fs-muted' : 'fs-error'}
					role={result.ok ? 'status' : 'alert'}
					data-testid="rag-test-result"
				>
					{result.text}
					{#if result.detail}<br /><code>{result.detail}</code>{/if}
				</p>
				{#if result.networkError}
					<p class="fs-muted">{t('rag.corsHint', { origin })}</p>
				{/if}
			{/if}
		</article>
	{/each}
	<div class="fs-inline-actions">
		<button class="fs-btn fs-btn-secondary" type="button" data-testid="rag-add" onclick={add}
			>{t('rag.add')}</button
		>
		<button
			class="fs-btn fs-btn-primary"
			type="button"
			data-testid="rag-save"
			onclick={() => void save()}>{t('common.save')}</button
		>
	</div>
	{#if error}<p class="fs-error" role="alert" data-testid="rag-error">{t(error)}</p>{/if}
	{#if message}<p class="fs-muted" role="status">{message}</p>{/if}
</div>

<style>
	.fs-rag-stack {
		display: flex;
		flex-direction: column;
		gap: 16px;
	}
	.fs-field {
		margin-bottom: 12px;
	}
	.fs-inline-actions {
		align-items: flex-end;
	}
</style>
