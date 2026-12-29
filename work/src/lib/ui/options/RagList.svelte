<script lang="ts">
	import { untrack } from 'svelte'
	import { t } from '../i18n'
	import { isInsecureRemoteHttpUrl } from './localAccess'
	import type { FsRagEndpoints, RagEndpoint, RagMode } from '../../model/types'

	const modes: RagMode[] = ['local', 'global', 'hybrid', 'naive', 'mix']

	let {
		ragEndpoints,
		onsave,
	}: {
		ragEndpoints: FsRagEndpoints
		onsave: (next: FsRagEndpoints) => Promise<boolean> | boolean
	} = $props()

	let list = $state<RagEndpoint[]>(untrack(() => JSON.parse(JSON.stringify(ragEndpoints.list))))
	let error = $state('')
	let message = $state('')

	function add(): void {
		list = [
			...list,
			{ id: crypto.randomUUID(), title: '', url: '', apiKey: '', mode: 'hybrid', top_k: 5 },
		]
	}

	function cleanedList(): RagEndpoint[] {
		return list.map((entry) => {
			const raw = entry.top_k as unknown
			const n = typeof raw === 'number' && Number.isFinite(raw) ? Math.round(raw) : 5
			return {
				...entry,
				title: entry.title.trim(),
				url: entry.url.trim(),
				top_k: Math.min(50, Math.max(1, n)),
			}
		})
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
		if (await onsave({ list: JSON.parse(JSON.stringify(cleaned)) as RagEndpoint[] })) {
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
		const ok = await onsave({ list: JSON.parse(JSON.stringify(nextList)) as RagEndpoint[] })
		if (!ok) list = previous
	}
</script>

<div class="fs-rag-stack" data-testid="rag-list">
	{#if list.length === 0}<p class="fs-muted">{t('rag.empty')}</p>{/if}
	{#each list as entry, index (entry.id)}
		<article class="fs-card" data-testid="rag-card">
			<div class="fs-field">
				<label class="fs-label" for={'rag-title-' + index}>{t('endpoint.title')}</label>
				<input class="fs-input" id={'rag-title-' + index} bind:value={entry.title} />
			</div>
			<div class="fs-field">
				<label class="fs-label" for={'rag-url-' + index}>{t('endpoint.url')}</label>
				<input class="fs-input" id={'rag-url-' + index} type="url" bind:value={entry.url} />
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
				<button class="fs-btn fs-btn-ghost" type="button" onclick={() => void remove(index)}
					>{t('common.delete')}</button
				>
			</div>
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
