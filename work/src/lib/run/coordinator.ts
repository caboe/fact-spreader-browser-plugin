import type {
	ActiveInput,
	ActiveRun,
	CapturePayload,
	Draft,
	DraftContext,
	Endpoint,
	ErrorCode,
	Input,
	PendingCapture,
	RunResult,
	RunState,
	Settings,
	Snapshot,
	ApiError,
} from '../model/types'
import { ERROR_CODES } from '../model/types'
import type { InputPart } from '../model/types'
import { isErrorCode, isRecord, newId } from '../model/schema'
import type { StorageAreaLike } from '../storage/local'
import { readSettings, writeSettingsKey } from '../storage/local'
import type { SessionStore } from '../storage/session'
import {
	buildPayload,
	inlineUserText,
	parseDataUrl,
	type PayloadOptions,
	type ResolvedPart,
} from './payload'
import { readStream, StreamParseError, StreamProviderError } from './stream'
import { t } from '../ui/i18n'
import {
	allRoles,
	assembleSystemPrompt,
	effectiveTemplate,
	findRole,
} from '../prompt/getSystemRole'
import { DEFAULT_ROLE_ID, type LocalKey } from '../model/schema'

export interface CoordinatorMedia {
	dataUrl: string
	mimeType: string
}

export interface CoordinatorDeps {
	local: StorageAreaLike
	session: SessionStore
	fetchImpl?: typeof fetch
	getMedia?: (id: string) => Promise<CoordinatorMedia | null>
	deleteMedia?: (id: string) => Promise<void>
	now?: () => number
	newId?: () => string
	onChange?: () => void
}

export interface CoordinatorOptions {
	getTab?: (tabId: number) => Promise<{ url?: string; title?: string } | null>
}

export type Ok<T = Record<string, unknown>> = ({ ok: true } & T) | ApiError

function fail(code: ErrorCode, detail?: string): ApiError {
	return detail === undefined ? { ok: false, code } : { ok: false, code, detail }
}

interface CurrentRun {
	runId: string
	tabId: number
	controller: AbortController
	state: RunState
	startedAt: number
	heartbeatTimer: ReturnType<typeof setInterval> | null
	lastPersistAt: number
	writeChain: Promise<void>
	text: string
	reasoning: string
	warnings: string[]
	draft: Draft
	snapshot: RunResult
}

export interface EffectiveInput {
	mode: 'text' | 'images' | 'video'
	text: string
	mediaIds: string[]
	imageSkipped: boolean
}

interface PreparedRun {
	effective: EffectiveInput
	images: CoordinatorMedia[]
	contextImages: CoordinatorMedia[]
	videoMedia: CoordinatorMedia | null
}

export const MAX_CONTEXT_IMAGES = 4
export const RAG_TIMEOUT_MS = 15_000

export function contextImageIds(context: DraftContext | null | undefined): string[] {
	return context?.mediaIds?.length ? context.mediaIds : []
}

export function inputImageIds(input: Input): string[] {
	if (input.kind !== 'image') return []
	if (input.mediaIds?.length) return input.mediaIds
	return input.mediaId ? [input.mediaId] : []
}

export function resolveEffectiveInput(draft: Draft, endpoint: Endpoint): EffectiveInput {
	const input = draft.input
	const imageIds = inputImageIds(input)
	if (imageIds.length > 0) {
		if (draft.activeInput === 'manual') {
			return { mode: 'text', text: draft.manualText ?? '', mediaIds: [], imageSkipped: false }
		}
		if (endpoint.canProcessImages) {
			return { mode: 'images', text: input.text ?? '', mediaIds: imageIds, imageSkipped: false }
		}
		return { mode: 'text', text: input.text ?? '', mediaIds: [], imageSkipped: true }
	}
	if (input.kind === 'video') {
		return { mode: 'video', text: input.text ?? '', mediaIds: [], imageSkipped: false }
	}
	if (draft.activeInput === 'manual') {
		return {
			mode: 'text',
			text: draft.manualText ?? input.text ?? '',
			mediaIds: [],
			imageSkipped: false,
		}
	}
	return { mode: 'text', text: input.text ?? '', mediaIds: [], imageSkipped: false }
}

export class Coordinator {
	private current: CurrentRun | null = null
	private starting = false
	private opts: CoordinatorOptions

	constructor(
		private deps: CoordinatorDeps,
		opts: CoordinatorOptions = {},
	) {
		this.opts = opts
	}

	private now(): number {
		return this.deps.now ? this.deps.now() : Date.now()
	}

	private id(): string {
		return this.deps.newId ? this.deps.newId() : newId()
	}

	private change(): void {
		this.deps.onChange?.()
	}

	private get fetchImpl(): typeof fetch {
		return (
			this.deps.fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init))
		)
	}

	private async settings(): Promise<Settings> {
		return (await readSettings(this.deps.local)).settings
	}

	/** Load the session mirror and close any run that died with the previous worker. */
	async init(): Promise<void> {
		await this.deps.session.load()
		const active = this.deps.session.state.activeRun
		if (active && !this.current) {
			const draft = this.deps.session.getDraft(active.tabId)
			if (draft?.result && draft.result.runId === active.runId) {
				const result: RunResult = {
					...draft.result,
					state: 'INTERRUPTED',
					error: { code: 'WORKER_RESTARTED' },
					finishedAt: this.now(),
					partial: draft.result.text.length > 0,
				}
				await this.deps.session.setDraft(active.tabId, { ...draft, result, updatedAt: this.now() })
			}
			await this.deps.session.setActiveRun(null)
		}
		await this.cleanupExpiredPending()
	}

	async cleanupExpiredPending(): Promise<void> {
		const now = this.now()
		let changed = false
		for (const [tabId, list] of Object.entries(this.deps.session.state.pending)) {
			const alive = list.filter((item) => item.expiresAt > now)
			if (alive.length !== list.length) {
				await this.deps.session.setPending(Number(tabId), alive)
				changed = true
			}
		}
		if (changed) this.change()
	}

	async getSnapshot(tabId: number, capture?: Snapshot['capture']): Promise<Snapshot> {
		const settings = await this.settings()
		return {
			tabId,
			draft: this.deps.session.getDraft(tabId),
			pending: this.deps.session.getPending(tabId).filter((p) => p.expiresAt > this.now()),
			activeRun: this.deps.session.state.activeRun,
			settings,
			capture: capture ?? { selection: null, canPrefill: false, canPick: false },
		}
	}

	private async setActiveRun(activeRun: ActiveRun | null): Promise<void> {
		await this.deps.session.setActiveRun(activeRun)
	}

	async startRun(tabId: number): Promise<Ok<{ runId: string }> | ApiError> {
		if (this.starting || this.current || this.deps.session.state.activeRun) {
			return fail('RUN_ACTIVE')
		}
		this.starting = true
		try {
			return await this.startRunLocked(tabId)
		} finally {
			this.starting = false
		}
	}

	private async startRunLocked(tabId: number): Promise<Ok<{ runId: string }> | ApiError> {
		if (this.current || this.deps.session.state.activeRun) return fail('RUN_ACTIVE')
		const draft = this.deps.session.getDraft(tabId)
		if (!draft) return fail('EMPTY_INPUT')
		const settings = await this.settings()
		const endpoint =
			settings.endpoints.list.find((e) => e.id === settings.endpoints.selectedId) ??
			settings.endpoints.list.find((e) => e.id === settings.endpoints.lastUsedId) ??
			undefined
		if (!endpoint) return fail('NO_ENDPOINT')

		const prepared = await this.prepareRun(draft, endpoint)
		if (!prepared.ok) return fail(prepared.code)

		const runId = this.id()
		const startedAt = this.now()
		const role =
			findRole(settings.roles, settings.defaults.roleId) ??
			findRole(settings.roles, DEFAULT_ROLE_ID)
		const result: RunResult = {
			runId,
			state: 'LOADING',
			text: '',
			endpointTitle: endpoint.title,
			model: endpoint.model,
			roleName: role?.id ?? DEFAULT_ROLE_ID,
			startedAt,
			partial: false,
			seen: false,
			warnings: [],
		}
		const nextDraft: Draft = { ...draft, result, updatedAt: startedAt }
		await this.deps.session.setDraft(tabId, nextDraft)
		const active: ActiveRun = { runId, tabId, state: 'LOADING', startedAt, heartbeatAt: startedAt }
		await this.setActiveRun(active)

		const current: CurrentRun = {
			runId,
			tabId,
			controller: new AbortController(),
			state: 'LOADING',
			startedAt,
			heartbeatTimer: null,
			lastPersistAt: 0,
			writeChain: Promise.resolve(),
			text: '',
			reasoning: '',
			warnings: [],
			draft: nextDraft,
			snapshot: result,
		}
		this.current = current
		current.heartbeatTimer = setInterval(() => {
			void this.heartbeat(current).catch(() => {})
		}, 20000)
		this.change()
		void this.execute(current, settings, endpoint, prepared.value).catch(() => {})
		return { ok: true, runId }
	}

	private async prepareRun(
		draft: Draft,
		endpoint: Endpoint,
	): Promise<{ ok: true; value: PreparedRun } | { ok: false; code: ErrorCode }> {
		const effective = resolveEffectiveInput(draft, endpoint)
		const input = draft.input
		if (input.kind === 'image' && inputImageIds(input).length === 0) {
			return { ok: false, code: 'MEDIA_MISSING' }
		}

		const contextImages = await this.loadContextImages(draft, endpoint)

		if (effective.mode === 'video') {
			if (!input.videoUrl && !input.mediaId) return { ok: false, code: 'MEDIA_MISSING' }
			if (!endpoint.canProcessVideo) return { ok: false, code: 'ENDPOINT_NOT_CAPABLE' }
			let videoMedia: CoordinatorMedia | null = null
			if (input.mediaId && this.deps.getMedia) {
				try {
					videoMedia = await this.deps.getMedia(input.mediaId)
				} catch {
					videoMedia = null
				}
				if (!videoMedia) return { ok: false, code: 'MEDIA_MISSING' }
			}
			return { ok: true, value: { effective, images: [], contextImages, videoMedia } }
		}

		if (effective.mode === 'images') {
			const images: CoordinatorMedia[] = []
			for (const id of effective.mediaIds) {
				let item: CoordinatorMedia | null = null
				if (this.deps.getMedia) {
					try {
						item = await this.deps.getMedia(id)
					} catch {
						item = null
					}
				}
				if (!item) return { ok: false, code: 'MEDIA_MISSING' }
				images.push(item)
			}
			return { ok: true, value: { effective, images, contextImages, videoMedia: null } }
		}

		if (effective.imageSkipped && !effective.text.trim()) {
			return { ok: false, code: 'ENDPOINT_NOT_CAPABLE' }
		}
		if (!effective.text.trim()) return { ok: false, code: 'EMPTY_INPUT' }
		return { ok: true, value: { effective, images: [], contextImages, videoMedia: null } }
	}

	private async loadContextImages(draft: Draft, endpoint: Endpoint): Promise<CoordinatorMedia[]> {
		if (!draft.context.enabled || !endpoint.canProcessImages || !this.deps.getMedia) return []
		const out: CoordinatorMedia[] = []
		for (const id of contextImageIds(draft.context)) {
			try {
				const item = await this.deps.getMedia(id)
				if (item) out.push(item)
			} catch {
				// Missing context media is skipped; the run itself can still proceed.
			}
		}
		return out
	}

	private async heartbeat(current: CurrentRun): Promise<void> {
		if (this.current !== current) return
		const active = this.deps.session.state.activeRun
		if (!active || active.runId !== current.runId) return
		await this.setActiveRun({ ...active, state: current.state, heartbeatAt: this.now() })
	}

	private mergeDraftResult(current: CurrentRun, result: RunResult): Draft {
		const latest = this.deps.session.getDraft(current.tabId) ?? current.draft
		const prevResult = latest.result?.runId === result.runId ? latest.result : undefined
		const nextResult: RunResult = {
			...result,
			seen: result.seen || Boolean(prevResult?.seen),
		}
		current.snapshot = nextResult
		const draft: Draft = { ...latest, result: nextResult, updatedAt: this.now() }
		current.draft = draft
		return draft
	}

	private async writeState(
		current: CurrentRun,
		state: RunState,
		extra: Partial<RunResult> = {},
	): Promise<void> {
		if (this.current !== current) return
		current.state = state
		const result: RunResult = {
			...current.snapshot,
			state,
			text: current.text,
			reasoning: current.reasoning || undefined,
			warnings: [...current.warnings],
			partial: state === 'CANCELLED' || state === 'INTERRUPTED' || state === 'ERROR',
			...extra,
		}
		const draft = this.mergeDraftResult(current, result)
		await this.deps.session.setDraft(current.tabId, draft)
		const active = this.deps.session.state.activeRun
		if (active?.runId === current.runId) {
			await this.setActiveRun({ ...active, state, heartbeatAt: this.now() })
		}
		this.change()
	}

	private async persistProgress(current: CurrentRun, force = false): Promise<void> {
		const now = this.now()
		if (!force && now - current.lastPersistAt < 250) return
		current.lastPersistAt = now
		// Serialize storage writes so concurrent deltas cannot commit older text last.
		current.writeChain = current.writeChain
			.then(async () => {
				if (this.current !== current) return
				const result: RunResult = {
					...current.snapshot,
					state: current.state,
					text: current.text,
					reasoning: current.reasoning || undefined,
					warnings: [...current.warnings],
					partial: true,
				}
				const draft = this.mergeDraftResult(current, result)
				await this.deps.session.setDraft(current.tabId, draft)
				this.change()
			})
			.catch(() => {})
		await current.writeChain
	}

	private async finish(
		current: CurrentRun,
		state: RunState,
		error?: RunResult['error'],
		extra: Partial<RunResult> = {},
	): Promise<void> {
		if (current.heartbeatTimer) clearInterval(current.heartbeatTimer)
		current.heartbeatTimer = null
		if (this.current !== current) return
		try {
			await this.writeState(current, state, {
				finishedAt: this.now(),
				error,
				partial: state === 'CANCELLED' || state === 'INTERRUPTED',
				...extra,
			})
			await this.setActiveRun(null)
		} finally {
			if (this.current === current) this.current = null
			this.change()
		}
	}

	private async execute(
		current: CurrentRun,
		settings: Settings,
		endpoint: Endpoint,
		prepared: PreparedRun,
	): Promise<void> {
		try {
			const { effective, images, contextImages, videoMedia } = prepared
			const draft = current.draft
			if (
				draft.context.enabled &&
				contextImageIds(draft.context).length > 0 &&
				!endpoint.canProcessImages
			) {
				current.warnings.push(t('popup.contextImageSkipped'))
			}
			const template = effectiveTemplate(settings.roles)
			const role =
				findRole(settings.roles, settings.defaults.roleId) ??
				findRole(settings.roles, DEFAULT_ROLE_ID)
			const contextText = draft.context.enabled ? draft.context.text : undefined
			const systemText = assembleSystemPrompt(
				template,
				role?.role ?? '',
				settings.defaults.wordCount,
				contextText,
			)
			let userText = effective.text

			const useRag = settings.defaults.useRag && settings.defaults.ragEndpointIds.length > 0
			let ragPrefix = ''
			if (useRag && userText.trim().length >= 3) {
				await this.writeState(current, 'FETCHING_RAG')
				const rag = await this.fetchRag(settings, userText, current.controller.signal)
				if (current.controller.signal.aborted) throw new DOMException('Aborted', 'AbortError')
				current.warnings.push(...rag.warnings)
				if (rag.context) {
					ragPrefix = rag.context + '\n\n'
					userText = ragPrefix + userText
				}
			}
			if (effective.imageSkipped) current.warnings.push(t('popup.imageSkipped'))

			let resolvedParts: ResolvedPart[] | undefined
			if (effective.mode === 'images' && draft.input.parts?.length) {
				const byId = new Map(effective.mediaIds.map((id, i) => [id, images[i]]))
				resolvedParts = []
				for (const p of draft.input.parts) {
					if (p.type === 'text') resolvedParts.push({ type: 'text', text: p.text })
					else {
						const media = byId.get(p.mediaId)
						if (media) {
							resolvedParts.push({
								type: 'image',
								dataUrl: media.dataUrl,
								mimeType: media.mimeType,
							})
						}
					}
				}
			}

			const placement = endpoint.rolePlacement
			const hasOrdered = Boolean(resolvedParts && resolvedParts.length > 0)
			const systemForRequest = placement === 'inline' ? '' : systemText
			const userForRequest =
				placement === 'inline' && !hasOrdered
					? inlineUserText(systemText, userText, placement)
					: userText
			if (hasOrdered && placement === 'inline' && systemText) {
				resolvedParts = [{ type: 'text', text: systemText + '\n\n' }, ...resolvedParts!]
			}
			if (hasOrdered && ragPrefix) {
				resolvedParts = [{ type: 'text', text: ragPrefix }, ...resolvedParts!]
			}

			const requestOptions: PayloadOptions = {
				apiType: endpoint.apiType,
				url: endpoint.url,
				model: endpoint.model,
				apiKey: endpoint.apiKey,
				maxTokens: endpoint.maxTokens,
				systemText: systemForRequest,
				userText: userForRequest,
				sampling: settings.defaults.sampling,
				rolePlacement: placement,
				input:
					effective.mode === 'text' && draft.input.kind === 'image'
						? { ...draft.input, kind: 'text' }
						: draft.input,
				media: videoMedia ? { mimeType: videoMedia.mimeType, dataUrl: videoMedia.dataUrl } : null,
				medias: images.map((img) => ({ mimeType: img.mimeType, dataUrl: img.dataUrl })),
				contextImages: contextImages.map((img) => ({
					mimeType: img.mimeType,
					dataUrl: img.dataUrl,
				})),
				parts: hasOrdered ? resolvedParts : undefined,
				thinkingMode: draft.thinking === true ? 'on' : 'off',
			}

			let payload = buildPayload(requestOptions)
			let response = await this.fetchImpl(payload.url, {
				...payload.init,
				signal: current.controller.signal,
			})
			if (!response.ok && response.status === 400) {
				// Models with mandatory reasoning reject disabling (e.g. MiniMax M4 on OpenRouter,
				// whose default effort is "max"). Retry with minimal effort first, then model default.
				const candidates: PayloadOptions['thinkingMode'][] = []
				if (requestOptions.thinkingMode === 'off') candidates.push('low')
				candidates.push('default')
				for (const mode of candidates) {
					const fallback = buildPayload({ ...requestOptions, thinkingMode: mode })
					if (fallback.init.body === payload.init.body) continue
					payload = fallback
					response = await this.fetchImpl(payload.url, {
						...payload.init,
						signal: current.controller.signal,
					})
					if (response.ok || response.status !== 400) break
				}
			}
			if (!response.ok) {
				const status = response.status
				if (status === 401 || status === 403) {
					await this.finish(current, 'ERROR', { code: 'AUTH_FAILED' })
					return
				}
				if (status === 429) {
					await this.finish(current, 'ERROR', { code: 'RATE_LIMITED' })
					return
				}
				await this.finish(current, 'ERROR', {
					code: 'HTTP_ERROR',
					detail: String(status) + ' ' + (response.statusText || ''),
				})
				return
			}
			if (!response.body) {
				await this.finish(current, 'ERROR', { code: 'BAD_RESPONSE' })
				return
			}
			const contentType = response.headers?.get?.('content-type') ?? ''
			if (contentType.toLowerCase().includes('text/html')) {
				await this.finish(current, 'ERROR', { code: 'BAD_RESPONSE' })
				return
			}

			await this.writeState(current, 'THINKING')
			const summary = await readStream(
				response.body,
				endpoint.apiType,
				(delta) => {
					if (delta.text) {
						if (current.state !== 'STREAMING') {
							current.state = 'STREAMING'
						}
						current.text += delta.text
					}
					if (delta.reasoning) current.reasoning += delta.reasoning
					void this.persistProgress(current)
				},
				{ signal: current.controller.signal },
			)
			await this.persistProgress(current, true)
			if ((!current.text.trim() && !current.reasoning.trim()) || !summary.completed) {
				await this.finish(current, 'ERROR', { code: 'BAD_RESPONSE' })
				return
			}
			const finishReason = summary.finishReason?.toLowerCase() ?? ''
			const truncated = finishReason === 'length' || finishReason === 'max_tokens'
			if (truncated) current.warnings.push(t('popup.truncated'))
			await this.finish(current, 'FINISHED', undefined, truncated ? { partial: true } : {})
		} catch (error) {
			if (this.current !== current) return
			if (
				current.controller.signal.aborted ||
				(error instanceof Error && error.name === 'AbortError')
			) {
				await this.finish(current, 'CANCELLED')
				return
			}
			if (error instanceof StreamParseError) {
				await this.finish(current, 'ERROR', {
					code: 'BAD_RESPONSE',
					detail: error instanceof StreamProviderError ? error.message : undefined,
				})
				return
			}
			await this.finish(current, 'ERROR', {
				code: 'NETWORK',
				detail: error instanceof Error ? error.name + ': ' + error.message : String(error),
			})
		}
	}

	private async fetchRag(
		settings: Settings,
		query: string,
		runSignal: AbortSignal,
	): Promise<{ context: string; warnings: string[] }> {
		const warnings: string[] = []
		const contexts: string[] = []
		for (const id of settings.defaults.ragEndpointIds) {
			if (runSignal.aborted) throw new DOMException('Aborted', 'AbortError')
			const endpoint = settings.ragEndpoints.list.find((entry) => entry.id === id)
			if (!endpoint) continue
			try {
				const signal = AbortSignal.any([runSignal, AbortSignal.timeout(RAG_TIMEOUT_MS)])
				const response = await this.fetchImpl(endpoint.url, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json', 'X-API-Key': endpoint.apiKey },
					body: JSON.stringify({ query, mode: endpoint.mode, top_k: endpoint.top_k }),
					redirect: 'error',
					credentials: 'omit',
					cache: 'no-store',
					signal,
				})
				if (runSignal.aborted) throw new DOMException('Aborted', 'AbortError')
				if (!response.ok) {
					warnings.push('RAG ' + endpoint.title + ': HTTP ' + response.status)
					continue
				}
				const data: unknown = await response.json()
				if (runSignal.aborted) throw new DOMException('Aborted', 'AbortError')
				const text = extractRagText(data)
				if (text)
					contexts.push(
						'ADDITIONAL CONTEXT FROM KNOWLEDGE GRAPH (' + endpoint.title + '):\n' + text,
					)
				else warnings.push(t('rag.warningEmpty', { title: endpoint.title }))
			} catch (error) {
				// User cancellation must not be swallowed as a "RAG unreachable" warning.
				if (runSignal.aborted) throw error
				warnings.push(t('rag.warningUnreachable', { title: endpoint.title }))
			}
		}
		return { context: contexts.join('\n\n'), warnings }
	}

	async cancelRun(runId: string): Promise<{ ok: true } | ApiError> {
		const current = this.current
		if (!current || current.runId !== runId) return fail('RUN_NOT_FOUND')
		current.controller.abort()
		await this.finish(current, 'CANCELLED')
		return { ok: true }
	}

	async resetDraft(tabId: number): Promise<{ ok: true } | ApiError> {
		const active = this.current
		if (active && active.tabId === tabId) {
			active.controller.abort()
			await this.finish(active, 'CANCELLED')
		}
		await this.deps.session.removeDraft(tabId)
		await this.deps.session.setPending(tabId, [])
		this.change()
		return { ok: true }
	}

	async updateDraft(
		tabId: number,
		patch: {
			input?: Partial<Input>
			context?: Partial<Draft['context']>
			thinking?: boolean
			manualText?: string
			activeInput?: ActiveInput
		},
	): Promise<Ok<{ draft: Draft }> | ApiError> {
		const existing = this.deps.session.getDraft(tabId)
		const now = this.now()
		const base: Draft = existing ?? {
			input: { kind: 'text', text: '', source: 'typed', edited: false },
			context: { enabled: false, text: '' },
			updatedAt: now,
		}
		const input: Input = { ...base.input, ...(patch.input ?? {}) }
		let manualText = 'manualText' in patch ? patch.manualText : base.manualText
		if (patch.manualText === undefined && patch.input?.text !== undefined) {
			// Direct typed-text patches also update the manual slot so both stay consistent.
			if (
				patch.input.source === 'typed' ||
				base.input.source !== 'selection' ||
				base.activeInput === 'manual'
			) {
				manualText = patch.input.text
			}
		}
		const draft: Draft = {
			...base,
			input,
			context: { ...base.context, ...(patch.context ?? {}) },
			thinking: patch.thinking ?? base.thinking ?? false,
			manualText,
			activeInput: 'activeInput' in patch ? patch.activeInput : base.activeInput,
			updatedAt: now,
		}
		await this.deps.session.setDraft(tabId, draft)
		await this.cleanupReplacedMedia(base.input, input)
		await this.cleanupReplacedContextMedia(base.context, draft.context)
		this.change()
		return { ok: true, draft }
	}

	private async cleanupReplacedContextMedia(
		previous: DraftContext,
		next: DraftContext,
	): Promise<void> {
		const keep = new Set(contextImageIds(next))
		const before = contextImageIds(previous)
		for (const id of before) {
			if (keep.has(id)) continue
			try {
				await this.deps.deleteMedia?.(id)
			} catch {
				// media cleanup is best effort
			}
		}
	}

	private async cleanupReplacedMedia(previous: Input, next: Input): Promise<void> {
		const keep = new Set(inputImageIds(next))
		const before = new Set([
			...inputImageIds(previous),
			...(previous.kind !== 'image' && previous.mediaId ? [previous.mediaId] : []),
		])
		for (const id of before) {
			if (keep.has(id)) continue
			try {
				await this.deps.deleteMedia?.(id)
			} catch {
				// best effort
			}
		}
	}

	async setResultSeen(tabId: number, runId: string): Promise<{ ok: true } | ApiError> {
		const draft = this.deps.session.getDraft(tabId)
		if (!draft?.result || draft.result.runId !== runId) return fail('RESULT_NOT_FOUND')
		await this.deps.session.setDraft(tabId, {
			...draft,
			result: { ...draft.result, seen: true },
			updatedAt: this.now(),
		})
		this.change()
		return { ok: true }
	}

	async saveSettings(key: LocalKey, value: unknown): Promise<{ ok: true } | ApiError> {
		const result = await writeSettingsKey(this.deps.local, key, value)
		if (!result.ok) return fail('STORAGE_ERROR', result.detail)
		this.change()
		return { ok: true }
	}

	async handleTabRemoved(tabId: number): Promise<void> {
		if (this.current?.tabId === tabId) {
			this.current.controller.abort()
			await this.finish(this.current, 'CANCELLED')
		}
		await this.deps.session.removeDraft(tabId)
		await this.deps.session.setPending(tabId, [])
		this.change()
	}

	async handleTabReplaced(oldTabId: number, newTabId: number): Promise<void> {
		const draft = this.deps.session.getDraft(oldTabId)
		if (draft) {
			await this.deps.session.setDraft(newTabId, draft)
			await this.deps.session.removeDraft(oldTabId)
		}
		const pending = this.deps.session.getPending(oldTabId)
		if (pending.length) {
			await this.deps.session.setPending(newTabId, pending)
			await this.deps.session.setPending(oldTabId, [])
		}
	}

	isSlotEmpty(tabId: number): boolean {
		const draft = this.deps.session.getDraft(tabId)
		if (!draft) return true
		const hasText =
			(draft.input.text ?? '').trim().length > 0 || (draft.manualText ?? '').trim().length > 0
		const hasMedia = Boolean(draft.input.mediaId || draft.input.videoUrl)
		const hasResult = Boolean(draft.result)
		const hasContext =
			draft.context.enabled &&
			(draft.context.text.trim().length > 0 || contextImageIds(draft.context).length > 0)
		return !hasText && !hasMedia && !hasResult && !hasContext
	}

	/** Appends an image to the draft's context without touching the main input. */
	async addContextImage(tabId: number, mediaId: string): Promise<Ok<{ draft: Draft }> | ApiError> {
		const now = this.now()
		const base: Draft = this.deps.session.getDraft(tabId) ?? {
			input: { kind: 'text', text: '', source: 'typed', edited: false },
			context: { enabled: false, text: '' },
			updatedAt: now,
		}
		const existing = contextImageIds(base.context)
		if (existing.includes(mediaId) || existing.length >= MAX_CONTEXT_IMAGES) {
			try {
				await this.deps.deleteMedia?.(mediaId)
			} catch {
				// best effort
			}
			return { ok: true, draft: base }
		}
		const draft: Draft = {
			...base,
			context: { ...base.context, enabled: true, mediaIds: [...existing, mediaId] },
			updatedAt: now,
		}
		await this.deps.session.setDraft(tabId, draft)
		this.change()
		return { ok: true, draft }
	}

	/** Appends region text and images to the draft's context without touching the main input. */
	async addContextRegion(
		tabId: number,
		text: string,
		mediaIds: string[],
	): Promise<Ok<{ draft: Draft }> | ApiError> {
		const now = this.now()
		const base: Draft = this.deps.session.getDraft(tabId) ?? {
			input: { kind: 'text', text: '', source: 'typed', edited: false },
			context: { enabled: false, text: '' },
			updatedAt: now,
		}
		const existingIds = contextImageIds(base.context)
		const newIds: string[] = []
		for (const id of mediaIds) {
			if (existingIds.includes(id) || newIds.includes(id)) continue
			if (existingIds.length + newIds.length >= MAX_CONTEXT_IMAGES) break
			newIds.push(id)
		}
		const dropped = mediaIds.filter((id) => !newIds.includes(id))
		for (const id of dropped) {
			try {
				await this.deps.deleteMedia?.(id)
			} catch {
				// media cleanup is best effort
			}
		}
		const mergedIds = [...existingIds, ...newIds]
		const trimmed = text.trim()
		const prevText = base.context.text.trimEnd()
		const mergedText =
			trimmed && prevText.trim() ? prevText + '\n\n' + trimmed : trimmed || base.context.text
		const hasContent = Boolean(mergedText.trim() || mergedIds.length)
		if (!hasContent) return { ok: true, draft: base }
		const draft: Draft = {
			...base,
			context: {
				...base.context,
				enabled: true,
				text: mergedText,
				mediaIds: mergedIds.length ? mergedIds : base.context.mediaIds,
			},
			updatedAt: now,
		}
		await this.deps.session.setDraft(tabId, draft)
		this.change()
		return { ok: true, draft }
	}
	/** Applies a capture directly to an empty slot or parks it as a PendingCapture. */
	async applyCapture(
		tabId: number,
		capture: CapturePayload,
	): Promise<Ok<{ conflict: boolean; pendingId?: string }> | ApiError> {
		if (this.isSlotEmpty(tabId)) {
			await this.writeCapture(tabId, capture, false)
			return { ok: true, conflict: false }
		}
		const now = this.now()
		const pending: PendingCapture = {
			id: this.id(),
			kind: capture.kind,
			role: capture.role,
			source: capture.source,
			text: capture.text,
			mediaId: capture.mediaId,
			mimeType: capture.mimeType,
			videoUrl: capture.videoUrl,
			videoKind: capture.videoKind,
			sourceUrl: capture.sourceUrl,
			createdAt: now,
			expiresAt: now + 5 * 60 * 1000,
		}
		await this.deps.session.setPending(tabId, [...this.deps.session.getPending(tabId), pending])
		this.change()
		return { ok: true, conflict: true, pendingId: pending.id }
	}

	private async writeCapture(
		tabId: number,
		capture: CapturePayload,
		appendContext: boolean,
	): Promise<void> {
		const previous = this.deps.session.getDraft(tabId)
		const now = this.now()
		const base: Draft = previous ?? {
			input: { kind: 'text', text: '', source: 'typed', edited: false },
			context: { enabled: false, text: '' },
			updatedAt: now,
		}
		let draft: Draft
		if (capture.role === 'context') {
			if (capture.kind === 'image' && capture.mediaId) {
				await this.addContextImage(tabId, capture.mediaId)
				return
			}
			const text = capture.text ?? ''
			const joined =
				appendContext && base.context.text.trim()
					? base.context.text.trimEnd() + '\n\n' + text
					: text
			draft = {
				...base,
				context: { ...base.context, enabled: true, text: joined },
				updatedAt: now,
			}
		} else {
			const keepIds = capture.mediaId ? new Set([capture.mediaId]) : new Set<string>()
			if (capture.mediaId) keepIds.add(capture.mediaId)
			for (const oldId of inputImageIds(previous?.input ?? base.input)) {
				if (keepIds.has(oldId)) continue
				try {
					await this.deps.deleteMedia?.(oldId)
				} catch {
					// media cleanup is best effort
				}
			}
			let input: Input
			if (capture.kind === 'text') {
				input = {
					kind: 'text',
					text: capture.text ?? '',
					source: capture.source,
					sourceUrl: capture.sourceUrl,
					edited: false,
				}
			} else if (capture.kind === 'image') {
				input = {
					kind: 'image',
					mediaId: capture.mediaId,
					mimeType: capture.mimeType,
					source: capture.source,
					sourceUrl: capture.sourceUrl,
					edited: false,
				}
			} else {
				input = {
					kind: 'video',
					videoUrl: capture.videoUrl,
					videoKind: capture.videoKind,
					mediaId: capture.mediaId,
					mimeType: capture.mimeType,
					source: capture.source,
					sourceUrl: capture.sourceUrl,
					edited: false,
				}
			}
			draft = { input, context: base.context, updatedAt: now }
		}
		await this.deps.session.setDraft(tabId, draft)
		this.change()
	}

	async resolvePending(
		tabId: number,
		pendingId: string,
		decision: 'accept' | 'discard' | 'append',
	): Promise<Ok<{ draft: Draft | null; pending: PendingCapture[] }> | ApiError> {
		const list = this.deps.session.getPending(tabId)
		const pending = list.find((item) => item.id === pendingId)
		if (!pending || pending.expiresAt <= this.now()) return fail('PENDING_NOT_FOUND')
		const rest = list.filter((item) => item.id !== pendingId)
		if (decision === 'discard') {
			if (pending.mediaId) {
				try {
					await this.deps.deleteMedia?.(pending.mediaId)
				} catch {
					// best effort
				}
			}
			await this.deps.session.setPending(tabId, rest)
			this.change()
			return { ok: true, draft: this.deps.session.getDraft(tabId), pending: rest }
		}
		if (this.current && this.current.tabId === tabId) {
			this.current.controller.abort()
			await this.finish(this.current, 'CANCELLED')
		}
		await this.writeCapture(
			tabId,
			{ ...pending, source: pending.source ?? 'contextMenu' } as CapturePayload,
			decision === 'append',
		)
		await this.deps.session.setPending(tabId, rest)
		this.change()
		return { ok: true, draft: this.deps.session.getDraft(tabId), pending: rest }
	}

	/** Applies the current page selection (text and/or images) to the tab slot. */
	async pageSelectionFromContent(
		tabId: number,
		text: string,
		url: string,
		images?: { mediaIds?: string[]; mimeType?: string; parts?: InputPart[] },
	): Promise<Ok<{ draft: Draft | null }> | ApiError> {
		if (
			(this.current && this.current.tabId === tabId) ||
			this.deps.session.state.activeRun?.tabId === tabId
		) {
			return fail('RUN_ACTIVE')
		}
		const mediaIds = images?.mediaIds ?? []
		if (!text.trim() && mediaIds.length === 0) {
			return { ok: true, draft: this.deps.session.getDraft(tabId) }
		}
		const previous = this.deps.session.getDraft(tabId)
		const now = this.now()
		const input: Input =
			mediaIds.length > 0
				? {
						kind: 'image',
						mediaId: mediaIds[0],
						mediaIds,
						parts: images?.parts?.length ? images.parts : undefined,
						text,
						mimeType: images?.mimeType ?? 'image/jpeg',
						source: 'selection',
						sourceUrl: url,
						edited: false,
					}
				: { kind: 'text', text, source: 'selection', sourceUrl: url, edited: false }
		const draft: Draft = {
			input,
			context: previous?.context ?? { enabled: false, text: '' },
			thinking: previous?.thinking ?? false,
			activeInput: 'selection',
			updatedAt: now,
		}
		await this.deps.session.setDraft(tabId, draft)
		if (previous) await this.cleanupReplacedMedia(previous.input, input)
		this.change()
		return { ok: true, draft }
	}

	hasActiveRun(): boolean {
		return this.current !== null
	}

	/** Aborts and clears any active run timer; used by tests and worker teardown. */
	dispose(): void {
		const current = this.current
		if (!current) return
		current.controller.abort()
		if (current.heartbeatTimer) clearInterval(current.heartbeatTimer)
		current.heartbeatTimer = null
		if (this.current === current) this.current = null
	}
}

export function extractRagText(data: unknown): string {
	if (typeof data === 'string') return data
	if (!isRecord(data)) return ''
	const strings: string[] = []
	const visit = (value: unknown): void => {
		if (typeof value === 'string') {
			strings.push(value)
			return
		}
		if (Array.isArray(value)) {
			value.forEach(visit)
			return
		}
		if (isRecord(value)) Object.values(value).forEach(visit)
	}
	for (const key of ['response', 'context', 'answer', 'result', 'data', 'contexts']) {
		if (data[key] !== undefined) visit(data[key])
	}
	if (strings.length === 0) visit(data)
	return strings.join('\n').slice(0, 20000)
}

export function isApiError(value: unknown): value is ApiError {
	return isRecord(value) && value.ok === false && isErrorCode(value.code)
}

export { ERROR_CODES, parseDataUrl, allRoles }
