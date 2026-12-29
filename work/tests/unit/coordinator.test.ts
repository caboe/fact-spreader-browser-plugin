import { describe, expect, it, vi } from 'vitest'
import { Coordinator } from '../../src/lib/run/coordinator'
import { SessionStore } from '../../src/lib/storage/session'
import { MemoryStorageArea } from '../support/MemoryStorageArea'
import { DEFAULT_ROLE_ID, KEYS, defaultDefaults } from '../../src/lib/model/schema'
import type { Endpoint } from '../../src/lib/model/types'
import { resolveEffectiveInput } from '../../src/lib/run/coordinator'

function makeEndpoint(over: Partial<Endpoint> = {}): Endpoint {
	return {
		id: 'e1',
		title: 'Test',
		url: 'http://127.0.0.1:9999/v1/chat/completions',
		apiKey: 'k',
		model: 'm',
		models: null,
		modelMode: 'manual',
		canProcessImages: true,
		canProcessVideo: true,
		rolePlacement: 'system',
		apiType: 'openai',
		...over,
	}
}

function seedLocal(local: MemoryStorageArea, endpoint = makeEndpoint()) {
	local.data[KEYS.endpoints] = {
		selectedId: endpoint.id,
		list: [endpoint],
		lastUsedId: endpoint.id,
	}
	local.data[KEYS.roles] = { custom: [], overrides: {} }
	local.data[KEYS.defaults] = defaultDefaults()
	local.data[KEYS.ragEndpoints] = { list: [] }
	local.data[KEYS.ui] = { hasSeenIntroduction: true }
	local.data[KEYS.meta] = { schemaVersion: 6, migratedFrom: null, migratedAt: 1 }
}

async function setup(fetchImpl: typeof fetch, endpoint?: Endpoint) {
	const local = new MemoryStorageArea()
	seedLocal(local, endpoint)
	const session = new SessionStore(new MemoryStorageArea())
	const mediaStore: Record<string, { mimeType: string; dataUrl: string }> = {}
	let counter = 0
	const coord = new Coordinator(
		{
			local,
			session,
			fetchImpl,
			now: () => Date.now(),
			newId: () => 'run-' + ++counter,
			getMedia: async (id) => mediaStore[id] ?? null,
		},
		{},
	)
	await coord.init()
	await session.setDraft(1, {
		input: { kind: 'text', text: 'Die Erde ist flach', source: 'typed', edited: false },
		context: { enabled: false, text: '' },
		updatedAt: 1,
	})
	return { coord, session, local, mediaStore }
}

function sseResponse(chunks: string[]): Response {
	const encoder = new TextEncoder()
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
			controller.close()
		},
	})
	return { ok: true, status: 200, statusText: 'OK', body } as unknown as Response
}

function controlledStream() {
	let ctrl!: ReadableStreamDefaultController<Uint8Array>
	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			ctrl = controller
		},
	})
	const encoder = new TextEncoder()
	return {
		stream,
		push: (text: string) => ctrl.enqueue(encoder.encode(text)),
		fail: () => ctrl.error(new DOMException('Aborted', 'AbortError')),
		close: () => ctrl.close(),
	}
}

async function waitFor(predicate: () => boolean, timeout = 3000): Promise<void> {
	const start = Date.now()
	while (!predicate()) {
		if (Date.now() - start > timeout) throw new Error('waitFor timed out')
		await new Promise((resolve) => setTimeout(resolve, 5))
	}
}

describe('run coordinator', () => {
	it('runs in the background and stores the final result in the tab slot', async () => {
		const fetchImpl = vi.fn(async () =>
			sseResponse([
				'data: {"choices":[{"delta":{"content":"Hallo "}}]}\n\n',
				'data: {"choices":[{"delta":{"content":"Welt"}}]}\n\n',
				'data: [DONE]\n\n',
			]),
		) as unknown as typeof fetch
		const { coord, session } = await setup(fetchImpl)
		const started = await coord.startRun(1)
		expect(started.ok).toBe(true)
		await waitFor(() => session.getDraft(1)?.result?.state === 'FINISHED')
		expect(session.getDraft(1)?.result?.text).toBe('Hallo Welt')
		expect(session.state.activeRun).toBeNull()
		expect(fetchImpl).toHaveBeenCalledTimes(1)
		const init = (fetchImpl as unknown as { mock: { calls: unknown[][] } }).mock
			.calls[0][1] as RequestInit
		expect(JSON.parse(String(init.body)).stream).toBe(true)
	})

	it('rejects an empty input and a missing endpoint', async () => {
		const fetchImpl = vi.fn() as unknown as typeof fetch
		const { coord, session } = await setup(fetchImpl)
		await session.setDraft(1, {
			input: { kind: 'text', text: '  ', source: 'typed', edited: false },
			context: { enabled: false, text: '' },
			updatedAt: 1,
		})
		expect(await coord.startRun(1)).toMatchObject({ ok: false, code: 'EMPTY_INPUT' })
		await session.removeDraft(1)
		expect(await coord.startRun(1)).toMatchObject({ ok: false, code: 'EMPTY_INPUT' })
	})

	it('reports RUN_ACTIVE, aborts and keeps the partial text as CANCELLED', async () => {
		const ctrl = controlledStream()
		const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
			init?.signal?.addEventListener('abort', () => ctrl.fail())
			return { ok: true, status: 200, statusText: 'OK', body: ctrl.stream } as unknown as Response
		}) as unknown as typeof fetch
		const { coord, session } = await setup(fetchImpl)
		const first = await coord.startRun(1)
		expect(first.ok).toBe(true)
		expect(await coord.startRun(1)).toMatchObject({ ok: false, code: 'RUN_ACTIVE' })
		ctrl.push('data: {"choices":[{"delta":{"content":"Teil "}}]}\n\n')
		await waitFor(() => session.getDraft(1)?.result?.state === 'STREAMING')
		const runId = (first as { runId: string }).runId
		await coord.cancelRun(runId)
		const result = session.getDraft(1)?.result
		expect(result?.state).toBe('CANCELLED')
		expect(result?.text).toContain('Teil')
		expect(result?.partial).toBe(true)
		expect(session.state.activeRun).toBeNull()
	})

	it('maps HTTP errors to AUTH_FAILED, RATE_LIMITED and HTTP_ERROR', async () => {
		for (const [status, code] of [
			[401, 'AUTH_FAILED'],
			[403, 'AUTH_FAILED'],
			[429, 'RATE_LIMITED'],
			[500, 'HTTP_ERROR'],
		] as const) {
			const fetchImpl = vi.fn(async () => ({
				ok: false,
				status,
				statusText: 'Nope',
			})) as unknown as typeof fetch
			const { coord, session } = await setup(fetchImpl)
			await coord.startRun(1)
			await waitFor(() => session.getDraft(1)?.result?.state === 'ERROR')
			expect(session.getDraft(1)?.result?.error?.code).toBe(code)
		}
	})

	it('maps a network failure and a malformed stream', async () => {
		const network = vi.fn(async () => {
			throw new TypeError('Failed to fetch')
		}) as unknown as typeof fetch
		const a = await setup(network)
		await a.coord.startRun(1)
		await waitFor(() => a.session.getDraft(1)?.result?.state === 'ERROR')
		expect(a.session.getDraft(1)?.result?.error?.code).toBe('NETWORK')

		const malformed = vi.fn(async () =>
			sseResponse(['data: {kaputt\n\n']),
		) as unknown as typeof fetch
		const b = await setup(malformed)
		await b.coord.startRun(1)
		await waitFor(() => b.session.getDraft(1)?.result?.state === 'ERROR')
		expect(b.session.getDraft(1)?.result?.error?.code).toBe('BAD_RESPONSE')
	})

	it('marks an orphaned active run as INTERRUPTED on the next worker start', async () => {
		const ctrl = controlledStream()
		const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
			init?.signal?.addEventListener('abort', () => ctrl.fail())
			return { ok: true, status: 200, statusText: 'OK', body: ctrl.stream } as unknown as Response
		}) as unknown as typeof fetch
		const { coord, session, local } = await setup(fetchImpl)
		await coord.startRun(1)
		ctrl.push('data: {"choices":[{"delta":{"content":"halb"}}]}\n\n')
		await waitFor(() => session.getDraft(1)?.result?.state === 'STREAMING')
		const next = new Coordinator({ local, session, fetchImpl }, {})
		await next.init()
		const result = session.getDraft(1)?.result
		expect(result?.state).toBe('INTERRUPTED')
		expect(result?.error?.code).toBe('WORKER_RESTARTED')
		expect(result?.text).toContain('halb')
		expect(session.state.activeRun).toBeNull()
	})

	it('updates, resets and marks results as seen', async () => {
		const fetchImpl = vi.fn(async () =>
			sseResponse(['data: {"choices":[{"delta":{"content":"ok"}}]}\n\n', 'data: [DONE]\n\n']),
		) as unknown as typeof fetch
		const { coord, session } = await setup(fetchImpl)
		await coord.updateDraft(1, {
			input: { text: 'neu', edited: true },
			context: { enabled: true, text: 'Kontext' },
		})
		expect(session.getDraft(1)?.input.text).toBe('neu')
		expect(session.getDraft(1)?.context.enabled).toBe(true)
		await coord.startRun(1)
		await waitFor(() => session.getDraft(1)?.result?.state === 'FINISHED')
		const runId = session.getDraft(1)!.result!.runId
		expect(await coord.setResultSeen(1, runId)).toEqual({ ok: true })
		expect(session.getDraft(1)?.result?.seen).toBe(true)
		await coord.resetDraft(1)
		expect(session.getDraft(1)).toBeNull()
	})

	it('includes enabled draft context in the system prompt and omits disabled context', async () => {
		const bodies: Record<string, unknown>[] = []
		const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
			bodies.push(JSON.parse(String(init?.body)))
			return sseResponse(['data: {"choices":[{"delta":{"content":"ok"}}]}\n\n', 'data: [DONE]\n\n'])
		}) as unknown as typeof fetch
		const { coord, session } = await setup(fetchImpl)

		await coord.updateDraft(1, { context: { enabled: true, text: 'Jahr 2024, Ort Berlin' } })
		expect(session.getDraft(1)?.context).toEqual({ enabled: true, text: 'Jahr 2024, Ort Berlin' })
		await coord.startRun(1)
		await waitFor(() => session.getDraft(1)?.result?.state === 'FINISHED')
		const firstSystem = (bodies[0].messages as { role: string; content: string }[]).find(
			(m) => m.role === 'system',
		)
		expect(firstSystem?.content).toContain('--ADDITIONAL CONTEXT--')
		expect(firstSystem?.content).toContain('Jahr 2024, Ort Berlin')

		await coord.updateDraft(1, { context: { enabled: false } })
		await coord.startRun(1)
		await waitFor(() => session.getDraft(1)?.result?.state === 'FINISHED' && bodies.length === 2)
		const secondSystem = (bodies[1].messages as { role: string; content: string }[]).find(
			(m) => m.role === 'system',
		)
		expect(secondSystem?.content).not.toContain('--ADDITIONAL CONTEXT--')
	})

	it('attaches context images to the user turn and preserves them when context text changes', async () => {
		const bodies: Record<string, unknown>[] = []
		const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
			bodies.push(JSON.parse(String(init?.body)))
			return sseResponse(['data: {"choices":[{"delta":{"content":"ok"}}]}\n\n', 'data: [DONE]\n\n'])
		}) as unknown as typeof fetch
		const { coord, session, mediaStore } = await setup(fetchImpl)
		mediaStore.ctx1 = { mimeType: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,Y3R4MQ==' }

		expect(await coord.addContextImage(1, 'ctx1')).toMatchObject({ ok: true })
		expect(session.getDraft(1)?.context).toEqual({
			enabled: true,
			text: '',
			mediaIds: ['ctx1'],
		})
		expect(coord.isSlotEmpty(1)).toBe(false)

		await coord.updateDraft(1, { context: { text: 'Quelle vom 12. Mai', enabled: true } })
		expect(session.getDraft(1)?.context.mediaIds).toEqual(['ctx1'])

		await coord.startRun(1)
		await waitFor(() => session.getDraft(1)?.result?.state === 'FINISHED')
		const userMsg = (bodies[0].messages as { role: string; content: unknown }[]).find(
			(m) => m.role === 'user',
		)
		const parts = userMsg!.content as {
			type: string
			text?: string
			image_url?: { url: string }
		}[]
		expect(Array.isArray(parts)).toBe(true)
		expect(parts[0].text).toBe('Die Erde ist flach')
		expect(
			parts.some(
				(p) => p.type === 'image_url' && p.image_url?.url === 'data:image/jpeg;base64,Y3R4MQ==',
			),
		).toBe(true)

		// Maximum of four context images; extra ones are dropped.
		for (const id of ['c2', 'c3', 'c4', 'c5']) await coord.addContextImage(1, id)
		expect(session.getDraft(1)?.context.mediaIds).toHaveLength(4)

		await coord.updateDraft(1, { context: { mediaIds: [] } })
		expect(session.getDraft(1)?.context.mediaIds).toEqual([])
	})

	it('appends region text and images to context without touching main input and respects the image cap', async () => {
		const fetchImpl = vi.fn() as unknown as typeof fetch
		const { coord, session, mediaStore } = await setup(fetchImpl)
		for (const id of ['r1', 'r2', 'r3', 'r4', 'r5']) {
			mediaStore[id] = { mimeType: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,' + id }
		}

		await coord.addContextRegion(1, 'Erster Bereich', ['r1', 'r2'])
		expect(session.getDraft(1)?.context).toEqual({
			enabled: true,
			text: 'Erster Bereich',
			mediaIds: ['r1', 'r2'],
		})
		expect(session.getDraft(1)?.input.text).toBe('Die Erde ist flach')

		await coord.addContextRegion(1, 'Zweiter Bereich', ['r3', 'r4', 'r5'])
		expect(session.getDraft(1)?.context.text).toBe('Erster Bereich\n\nZweiter Bereich')
		expect(session.getDraft(1)?.context.mediaIds).toEqual(['r1', 'r2', 'r3', 'r4'])

		// Pure text region on empty context draft enables context with text only.
		await session.setDraft(2, {
			input: { kind: 'text', text: '', source: 'typed', edited: false },
			context: { enabled: false, text: '' },
			updatedAt: 1,
		})
		await coord.addContextRegion(2, 'Nur Text im Kontext', [])
		expect(session.getDraft(2)?.context).toEqual({
			enabled: true,
			text: 'Nur Text im Kontext',
			mediaIds: undefined,
		})
	})

	it('skips context images for non-vision endpoints with a warning and deletes removed context media', async () => {
		const bodies: Record<string, unknown>[] = []
		const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
			bodies.push(JSON.parse(String(init?.body)))
			return sseResponse(['data: {"choices":[{"delta":{"content":"ok"}}]}\n\n', 'data: [DONE]\n\n'])
		}) as unknown as typeof fetch
		const { session, local, mediaStore } = await setup(fetchImpl)
		const deleted: string[] = []
		mediaStore.ctx1 = { mimeType: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,Y3R4MQ==' }
		const coord = new Coordinator(
			{
				local,
				session,
				fetchImpl,
				getMedia: async (id) => mediaStore[id] ?? null,
				deleteMedia: async (id) => {
					deleted.push(id)
					delete mediaStore[id]
				},
			},
			{},
		)
		seedLocal(local, makeEndpoint({ id: 'e-text', canProcessImages: false }))
		await coord.init()
		await session.setDraft(1, {
			input: { kind: 'text', text: 'Die Erde ist flach', source: 'typed', edited: false },
			context: { enabled: false, text: '' },
			updatedAt: 1,
		})

		await coord.addContextImage(1, 'ctx1')
		await coord.startRun(1)
		await waitFor(() => session.getDraft(1)?.result?.state === 'FINISHED')
		const userMsg = (bodies[0].messages as { role: string; content: unknown }[]).find(
			(m) => m.role === 'user',
		)
		expect(userMsg?.content).toBe('Die Erde ist flach')
		expect(session.getDraft(1)?.result?.warnings.length).toBeGreaterThan(0)

		await coord.updateDraft(1, { context: { mediaIds: [] } })
		expect(deleted).toEqual(['ctx1'])
	})

	it('refuses unsupported media and missing media', async () => {
		const fetchImpl = vi.fn() as unknown as typeof fetch
		const { coord, session } = await setup(fetchImpl)
		await session.setDraft(1, {
			input: { kind: 'image', source: 'typed', edited: false },
			context: { enabled: false, text: '' },
			updatedAt: 1,
		})
		expect(await coord.startRun(1)).toMatchObject({ ok: false, code: 'MEDIA_MISSING' })
		const endpoint = makeEndpoint({ canProcessImages: false })
		const b = await setup(fetchImpl, endpoint)
		await b.session.setDraft(1, {
			input: { kind: 'image', mediaId: 'm', source: 'typed', edited: false },
			context: { enabled: false, text: '' },
			updatedAt: 1,
		})
		expect(await b.coord.startRun(1)).toMatchObject({ ok: false, code: 'ENDPOINT_NOT_CAPABLE' })
	})

	it('sends page-selected text and images together and skips images on non-vision models', async () => {
		const bodies: Record<string, unknown>[] = []
		const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
			bodies.push(JSON.parse(String(init?.body)))
			return sseResponse(['data: {"choices":[{"delta":{"content":"OK"}}]}\n\n', 'data: [DONE]\n\n'])
		}) as unknown as typeof fetch
		const vision = makeEndpoint({ canProcessImages: true })
		const { coord, session, mediaStore } = await setup(fetchImpl, vision)
		mediaStore.m1 = { mimeType: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,AAA1' }
		mediaStore.m2 = { mimeType: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,AAA2' }

		await coord.pageSelectionFromContent(1, 'Markierter Seitentext', 'https://example.com', {
			mediaIds: ['m1', 'm2'],
			mimeType: 'image/jpeg',
		})
		const draft = session.getDraft(1)!
		expect(draft.input.kind).toBe('image')
		expect(draft.input.mediaIds).toEqual(['m1', 'm2'])
		expect(draft.input.text).toBe('Markierter Seitentext')

		expect((await coord.startRun(1)).ok).toBe(true)
		await waitFor(() => session.getDraft(1)?.result?.state === 'FINISHED')
		const content = (bodies[0].messages as { content: unknown }[])[1].content as Record<
			string,
			unknown
		>[]
		expect(Array.isArray(content)).toBe(true)
		expect(content.filter((p) => p.type === 'image_url')).toHaveLength(2)
		expect(content[0].text).toBe('Markierter Seitentext')

		// Same draft with a model that cannot process images: only text is sent.
		const textBodies: Record<string, unknown>[] = []
		const textFetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
			textBodies.push(JSON.parse(String(init?.body)))
			return sseResponse([
				'data: {"choices":[{"delta":{"content":"TEXT_OK"}}]}\n\n',
				'data: [DONE]\n\n',
			])
		}) as unknown as typeof fetch
		const nonVision = await setup(textFetch, makeEndpoint({ canProcessImages: false }))
		nonVision.mediaStore.m1 = mediaStore.m1
		await nonVision.session.setDraft(1, {
			...draft,
			result: undefined,
			updatedAt: 5,
		})
		expect((await nonVision.coord.startRun(1)).ok).toBe(true)
		await waitFor(() => nonVision.session.getDraft(1)?.result?.state === 'FINISHED')
		expect((textBodies[0].messages as { content: unknown }[])[1].content).toBe(
			'Markierter Seitentext',
		)
		expect(nonVision.session.getDraft(1)!.result!.warnings.length).toBeGreaterThan(0)
	})

	it('sends only manual text when activeInput is manual and restores page selection on switch', async () => {
		const bodies: Record<string, unknown>[] = []
		const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
			bodies.push(JSON.parse(String(init?.body)))
			return sseResponse(['data: {"choices":[{"delta":{"content":"OK"}}]}\n\n', 'data: [DONE]\n\n'])
		}) as unknown as typeof fetch
		const { coord, session, mediaStore } = await setup(
			fetchImpl,
			makeEndpoint({ canProcessImages: true }),
		)
		mediaStore.m1 = { mimeType: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,AAA1' }
		await session.setDraft(1, {
			input: {
				kind: 'image',
				mediaId: 'm1',
				mediaIds: ['m1'],
				text: 'Seitentext',
				source: 'imagePick',
				edited: false,
			},
			context: { enabled: false, text: '' },
			manualText: 'Eigener getippter Text',
			activeInput: 'manual',
			updatedAt: 1,
		})

		expect((await coord.startRun(1)).ok).toBe(true)
		await waitFor(() => session.getDraft(1)?.result?.state === 'FINISHED')
		expect((bodies[0].messages as { content: unknown }[])[1].content).toBe('Eigener getippter Text')

		await coord.updateDraft(1, { activeInput: 'selection' })
		expect((await coord.startRun(1)).ok).toBe(true)
		await waitFor(
			() =>
				session.getDraft(1)?.result?.text === 'OK' &&
				session.getDraft(1)?.result?.state === 'FINISHED' &&
				bodies.length === 2,
		)
		const content = (bodies[1].messages as { content: Record<string, unknown>[] }[])[1].content
		expect(content[0].text).toBe('Seitentext')
		expect(content[1].type).toBe('image_url')
	})

	it('still refuses a pure image for models without image support', async () => {
		const fetchImpl = vi.fn() as unknown as typeof fetch
		const { coord, session, mediaStore } = await setup(
			fetchImpl,
			makeEndpoint({ canProcessImages: false }),
		)
		mediaStore.m1 = { mimeType: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,AAA1' }
		await session.setDraft(1, {
			input: { kind: 'image', mediaId: 'm1', text: '', source: 'imagePick', edited: false },
			context: { enabled: false, text: '' },
			updatedAt: 1,
		})
		expect(await coord.startRun(1)).toMatchObject({ ok: false, code: 'ENDPOINT_NOT_CAPABLE' })
	})

	it('falls back via minimal effort to model default when disabling reasoning is rejected (400)', async () => {
		const endpoint = makeEndpoint({
			url: 'https://openrouter.ai/api/v1/chat/completions',
			model: 'google/gemini-3-flash-preview',
		})
		const bodies: Record<string, unknown>[] = []
		const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
			const body = JSON.parse(String(init?.body))
			bodies.push(body)
			if (body.reasoning) {
				return { ok: false, status: 400, statusText: 'Bad Request' } as unknown as Response
			}
			return sseResponse(['data: {"choices":[{"delta":{"content":"OK"}}]}\n\n', 'data: [DONE]\n\n'])
		}) as unknown as typeof fetch
		const { coord, session } = await setup(fetchImpl, endpoint)
		await coord.startRun(1)
		await waitFor(() => session.getDraft(1)?.result?.state === 'FINISHED')
		expect(bodies).toHaveLength(3)
		expect(bodies[0].reasoning).toEqual({ enabled: false })
		expect(bodies[1].reasoning).toEqual({ effort: 'low' })
		expect(bodies[2]).not.toHaveProperty('reasoning')
		expect(session.getDraft(1)?.result?.text).toBe('OK')
	})

	it('uses low effort reasoning for mandatory-thinking OpenRouter models like minimax-m4', async () => {
		const endpoint = makeEndpoint({
			url: 'https://openrouter.ai/api/v1/chat/completions',
			model: 'minimax/minimax-m4',
		})
		const bodies: Record<string, unknown>[] = []
		const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
			const body = JSON.parse(String(init?.body))
			bodies.push(body)
			if (body.reasoning?.enabled === false) {
				return { ok: false, status: 400, statusText: 'Bad Request' } as unknown as Response
			}
			return sseResponse(['data: {"choices":[{"delta":{"content":"OK"}}]}\n\n', 'data: [DONE]\n\n'])
		}) as unknown as typeof fetch
		const { coord, session } = await setup(fetchImpl, endpoint)
		await coord.startRun(1)
		await waitFor(() => session.getDraft(1)?.result?.state === 'FINISHED')
		expect(bodies).toHaveLength(2)
		expect(bodies[1].reasoning).toEqual({ effort: 'low' })
	})

	it('sends thinking off by default and enables thinking via updateDraft', async () => {
		const endpoint = makeEndpoint({
			url: 'https://openrouter.ai/api/v1/chat/completions',
			model: 'qwen/qwen3-32b',
		})
		const bodies: Record<string, unknown>[] = []
		const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
			bodies.push(JSON.parse(String(init?.body)))
			return sseResponse(['data: {"choices":[{"delta":{"content":"OK"}}]}\n\n', 'data: [DONE]\n\n'])
		}) as unknown as typeof fetch
		const { coord, session } = await setup(fetchImpl, endpoint)

		await coord.startRun(1)
		await waitFor(() => session.getDraft(1)?.result?.state === 'FINISHED')
		expect(bodies[0].reasoning).toEqual({ enabled: false })

		await coord.updateDraft(1, { thinking: true })
		expect(session.getDraft(1)?.thinking).toBe(true)
		await coord.startRun(1)
		await waitFor(() => session.getDraft(1)?.result?.state === 'FINISHED')
		expect(bodies[1].reasoning).toEqual({ enabled: true })
	})

	it('retries with model default thinking when enabling thinking is rejected (400)', async () => {
		const endpoint = makeEndpoint({
			url: 'https://api.deepseek.com/chat/completions',
			model: 'deepseek-reasoner',
		})
		const bodies: Record<string, unknown>[] = []
		const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
			const body = JSON.parse(String(init?.body))
			bodies.push(body)
			if (body.thinking?.type === 'enabled') {
				return { ok: false, status: 400, statusText: 'Bad Request' } as unknown as Response
			}
			return sseResponse(['data: {"choices":[{"delta":{"content":"OK"}}]}\n\n', 'data: [DONE]\n\n'])
		}) as unknown as typeof fetch
		const { coord, session } = await setup(fetchImpl, endpoint)
		await coord.updateDraft(1, { thinking: true })
		await coord.startRun(1)
		await waitFor(() => session.getDraft(1)?.result?.state === 'FINISHED')
		expect(bodies).toHaveLength(2)
		expect(bodies[0].thinking).toEqual({ type: 'enabled' })
		expect(bodies[1]).not.toHaveProperty('thinking')
	})
})

describe('interleaved page selection payload', () => {
	it('sends text and image blocks in the page order from input.parts', async () => {
		const bodies: Record<string, unknown>[] = []
		const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
			bodies.push(JSON.parse(String(init?.body)))
			return sseResponse(['data: {"choices":[{"delta":{"content":"OK"}}]}\n\n', 'data: [DONE]\n\n'])
		}) as unknown as typeof fetch
		const { coord, session, mediaStore } = await setup(
			fetchImpl,
			makeEndpoint({ canProcessImages: true }),
		)
		mediaStore.a = { mimeType: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,AAAA11' }
		mediaStore.b = { mimeType: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,BBBB22' }
		await coord.pageSelectionFromContent(1, 'Text eins Text zwei', 'https://example.com', {
			mediaIds: ['a', 'b'],
			mimeType: 'image/jpeg',
			parts: [
				{ type: 'text', text: 'Text eins' },
				{ type: 'image', mediaId: 'a' },
				{ type: 'text', text: 'Text zwei' },
				{ type: 'image', mediaId: 'b' },
			],
		})
		expect((await coord.startRun(1)).ok).toBe(true)
		await waitFor(() => session.getDraft(1)?.result?.state === 'FINISHED')
		const content = (bodies[0].messages as { role: string; content: { type: string }[] }[]).find(
			(m) => m.role === 'user',
		)!.content
		expect(content.map((p) => p.type)).toEqual(['text', 'image_url', 'text', 'image_url'])
	})

	it('allows only one startRun among parallel calls and keeps the run cancellable', async () => {
		const ctrl = controlledStream()
		const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
			init?.signal?.addEventListener('abort', () => ctrl.fail())
			return { ok: true, status: 200, statusText: 'OK', body: ctrl.stream } as unknown as Response
		}) as unknown as typeof fetch
		const { coord, session } = await setup(fetchImpl)
		const [a, b] = await Promise.all([coord.startRun(1), coord.startRun(1)])
		const results = [a, b]
		expect(results.filter((r) => r.ok)).toHaveLength(1)
		expect(results.filter((r) => !r.ok && r.code === 'RUN_ACTIVE')).toHaveLength(1)
		await waitFor(() => session.state.activeRun !== null)
		expect(fetchImpl).toHaveBeenCalledTimes(1)
		const activeRunId = session.state.activeRun!.runId
		expect(await coord.cancelRun(activeRunId)).toEqual({ ok: true })
		expect(session.getDraft(1)?.result?.state).toBe('CANCELLED')
		expect(coord.hasActiveRun()).toBe(false)
	})

	it('sends valid OpenAI gpt-5 payloads with default settings and finishes', async () => {
		const bodies: Record<string, unknown>[] = []
		const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
			bodies.push(JSON.parse(String(init?.body)))
			return sseResponse(['data: {"choices":[{"delta":{"content":"ok"}}]}\n\n', 'data: [DONE]\n\n'])
		}) as unknown as typeof fetch
		const endpoint = makeEndpoint({
			url: 'https://api.openai.com/v1/chat/completions',
			model: 'gpt-5',
			maxTokens: 2048,
		})
		const { coord, session } = await setup(fetchImpl, endpoint)
		expect((await coord.startRun(1)).ok).toBe(true)
		await waitFor(() => session.getDraft(1)?.result?.state === 'FINISHED')
		expect(bodies[0].reasoning_effort).toBe('low')
		expect(bodies[0].max_completion_tokens).toBe(2048)
		expect(bodies[0]).not.toHaveProperty('max_tokens')
		expect(bodies[0]).not.toHaveProperty('temperature')
		expect(bodies[0]).not.toHaveProperty('top_p')
	})

	it('treats provider stream error events, empty streams, HTML and early EOF as ERROR instead of FINISHED', async () => {
		const cases: { name: string; chunks?: string[]; response?: Response; detail?: string }[] = [
			{
				name: 'openai error event after partial text',
				chunks: [
					'data: {"choices":[{"delta":{"content":"teil"}}]}\n\n',
					'data: {"error":{"message":"Upstream kaputt"}}\n\n',
				],
				detail: 'Upstream kaputt',
			},
			{
				name: 'empty stream with DONE',
				chunks: ['data: [DONE]\n\n'],
			},
			{
				name: 'EOF without terminal event',
				chunks: ['data: {"choices":[{"delta":{"content":"unfertig"}}]}\n\n'],
			},
			{
				name: 'HTML maintenance page',
				response: new Response('<!doctype html><html><body>Wartung</body></html>', {
					status: 200,
					headers: { 'content-type': 'text/html; charset=utf-8' },
				}),
			},
		]
		for (const c of cases) {
			const fetchImpl = vi.fn(
				async () => c.response ?? sseResponse(c.chunks!),
			) as unknown as typeof fetch
			const { coord, session } = await setup(fetchImpl)
			expect((await coord.startRun(1)).ok).toBe(true)
			await waitFor(() => session.getDraft(1)?.result?.state === 'ERROR' && !coord.hasActiveRun())
			expect(session.getDraft(1)?.result?.error?.code).toBe('BAD_RESPONSE')
			if (c.detail) expect(session.getDraft(1)?.result?.error?.detail).toBe(c.detail)
			expect(coord.hasActiveRun()).toBe(false)
		}
	})

	it('surfaces Anthropic mid-stream error events as ERROR with provider detail', async () => {
		const fetchImpl = vi.fn(async () =>
			sseResponse([
				'data: {"type":"message_start","message":{"content":[]}}\n\n',
				'event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}\n\n',
			]),
		) as unknown as typeof fetch
		const { coord, session } = await setup(fetchImpl, makeEndpoint({ apiType: 'anthropic' }))
		await coord.startRun(1)
		await waitFor(() => session.getDraft(1)?.result?.state === 'ERROR')
		expect(session.getDraft(1)?.result?.error).toEqual({
			code: 'BAD_RESPONSE',
			detail: 'Overloaded',
		})
	})

	it('marks truncated responses (finish_reason length / max_tokens) as partial with a warning', async () => {
		const fetchImpl = vi.fn(async () =>
			sseResponse([
				'data: {"choices":[{"delta":{"content":"Teilantwort"}}]}\n\n',
				'data: {"choices":[{"delta":{},"finish_reason":"length"}]}\n\n',
			]),
		) as unknown as typeof fetch
		const { coord, session } = await setup(fetchImpl)
		await coord.startRun(1)
		await waitFor(() => session.getDraft(1)?.result?.state === 'FINISHED')
		const result = session.getDraft(1)!.result!
		expect(result.text).toBe('Teilantwort')
		expect(result.partial).toBe(true)
		expect(result.warnings.length).toBeGreaterThan(0)
	})

	it('keeps selection text intact across manual edits and sends according to activeInput', async () => {
		const bodies: Record<string, unknown>[] = []
		const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
			bodies.push(JSON.parse(String(init?.body)))
			return sseResponse(['data: {"choices":[{"delta":{"content":"OK"}}]}\n\n', 'data: [DONE]\n\n'])
		}) as unknown as typeof fetch
		const { coord, session } = await setup(fetchImpl)

		await coord.pageSelectionFromContent(
			1,
			'Originale Auswahl auf der Seite',
			'https://example.com',
		)
		expect(session.getDraft(1)?.activeInput).toBe('selection')

		await coord.updateDraft(1, { activeInput: 'manual', manualText: 'Meine eigene Fassung' })
		expect(session.getDraft(1)?.input.text).toBe('Originale Auswahl auf der Seite')
		expect((await coord.startRun(1)).ok).toBe(true)
		await waitFor(() => session.getDraft(1)?.result?.state === 'FINISHED')
		expect((bodies[0].messages as { content: unknown }[])[1].content).toBe('Meine eigene Fassung')

		await coord.updateDraft(1, { activeInput: 'selection' })
		expect(resolveEffectiveInput(session.getDraft(1)!, makeEndpoint()).text).toBe(
			'Originale Auswahl auf der Seite',
		)
		expect((await coord.startRun(1)).ok).toBe(true)
		await waitFor(() => bodies.length === 2 && session.getDraft(1)?.result?.state === 'FINISHED')
		expect((bodies[1].messages as { content: unknown }[])[1].content).toBe(
			'Originale Auswahl auf der Seite',
		)
	})

	it('falls back to the default role when defaults.roleId points to a deleted role', async () => {
		let systemPrompt = ''
		const fetchImpl = vi.fn(async (_url: unknown, init?: RequestInit) => {
			const body = JSON.parse(String(init?.body))
			systemPrompt =
				(body.messages as { role: string; content: string }[]).find((m) => m.role === 'system')
					?.content ?? ''
			return sseResponse(['data: {"choices":[{"delta":{"content":"OK"}}]}\n\n', 'data: [DONE]\n\n'])
		}) as unknown as typeof fetch
		const { coord, session, local } = await setup(fetchImpl)
		local.data[KEYS.defaults] = { ...defaultDefaults(), roleId: 'deleted-custom-role' }
		await coord.startRun(1)
		await waitFor(() => session.getDraft(1)?.result?.state === 'FINISHED')
		expect(session.getDraft(1)?.result?.roleName).toBe(DEFAULT_ROLE_ID)
		expect(systemPrompt.length).toBeGreaterThan(100)
		expect(systemPrompt).not.toContain('undefined')
	})
})

describe('Sprint 2 coordinator races and RAG cancellation', () => {
	it('refuses pageSelectionFromContent during an active run for the tab without clobbering the draft', async () => {
		const ctrl = controlledStream()
		const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
			init?.signal?.addEventListener('abort', () => ctrl.fail())
			return { ok: true, status: 200, statusText: 'OK', body: ctrl.stream } as unknown as Response
		}) as unknown as typeof fetch
		const { coord, session } = await setup(fetchImpl)
		const started = await coord.startRun(1)
		const runId = (started as { runId: string }).runId
		await waitFor(() => session.state.activeRun?.runId === runId)

		const res = await coord.pageSelectionFromContent(1, 'Neue Seitenauswahl', 'https://example.com')
		expect(res).toMatchObject({ ok: false, code: 'RUN_ACTIVE' })
		expect(session.getDraft(1)?.input.text).toBe('Die Erde ist flach')
		expect(session.getDraft(1)?.result?.runId).toBe(runId)

		ctrl.push('data: {"choices":[{"delta":{"content":"Ende"}}]}\n\n')
		await coord.cancelRun(runId)
		expect(session.getDraft(1)?.result?.state).toBe('CANCELLED')
	})

	it('merges progress writes onto the latest session draft and preserves seen=true', async () => {
		const ctrl = controlledStream()
		const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
			init?.signal?.addEventListener('abort', () => ctrl.fail())
			return { ok: true, status: 200, statusText: 'OK', body: ctrl.stream } as unknown as Response
		}) as unknown as typeof fetch
		const { coord, session } = await setup(fetchImpl)
		const started = await coord.startRun(1)
		const runId = (started as { runId: string }).runId
		ctrl.push('data: {"choices":[{"delta":{"content":"Teil1 "}}]}\n\n')
		await waitFor(() => Boolean(session.getDraft(1)?.result?.text.includes('Teil1')))

		// External updates while the run streams: context change and result marked seen.
		await coord.updateDraft(1, { context: { enabled: true, text: 'Waehrenddessen ergaenzt' } })
		expect(await coord.setResultSeen(1, runId)).toEqual({ ok: true })
		expect(session.getDraft(1)?.result?.seen).toBe(true)

		// Give at least 250 ms of stream time so a non-forced persistProgress also runs,
		// or force via more text and finish.
		await new Promise((r) => setTimeout(r, 280))
		ctrl.push('data: {"choices":[{"delta":{"content":"Teil2"}}]}\n\n')
		ctrl.push('data: [DONE]\n\n')
		ctrl.close()
		await waitFor(() => session.getDraft(1)?.result?.state === 'FINISHED')
		const draft = session.getDraft(1)!
		expect(draft.context.text).toBe('Waehrenddessen ergaenzt')
		expect(draft.result?.text).toBe('Teil1 Teil2')
		expect(draft.result?.seen).toBe(true)
		expect(session.state.activeRun).toBeNull()
	})

	it('aborts an in-flight RAG request on cancelRun without adding unreachable warnings', async () => {
		let ragSignal: AbortSignal | undefined
		const fetchImpl = vi.fn(async (url: unknown, init?: RequestInit) => {
			if (String(url).includes('/rag')) {
				ragSignal = init?.signal ?? undefined
				return new Promise<Response>((_resolve, reject) => {
					init?.signal?.addEventListener('abort', () => {
						reject(new DOMException('Aborted', 'AbortError'))
					})
				})
			}
			return sseResponse(['data: {"choices":[{"delta":{"content":"ok"}}]}\n\n', 'data: [DONE]\n\n'])
		}) as unknown as typeof fetch
		const { coord, session, local } = await setup(fetchImpl)
		local.data[KEYS.defaults] = { ...defaultDefaults(), useRag: true, ragEndpointIds: ['r1'] }
		local.data[KEYS.ragEndpoints] = {
			list: [
				{
					id: 'r1',
					title: 'Wissen',
					url: 'http://127.0.0.1:9999/rag',
					apiKey: '',
					mode: 'hybrid',
					top_k: 5,
				},
			],
		}
		const started = await coord.startRun(1)
		const runId = (started as { runId: string }).runId
		await waitFor(() => session.getDraft(1)?.result?.state === 'FETCHING_RAG' && Boolean(ragSignal))
		expect(ragSignal).toBeInstanceOf(AbortSignal)

		await coord.cancelRun(runId)
		await waitFor(() => session.getDraft(1)?.result?.state === 'CANCELLED')
		await new Promise((r) => setTimeout(r, 20))
		const result = session.getDraft(1)?.result
		expect(result?.state).toBe('CANCELLED')
		expect(result?.warnings.join(' ')).not.toContain('nicht erreichbar')
		expect(coord.hasActiveRun()).toBe(false)
	})
})

describe('storage latency and worker restart lifecycle', () => {
	it('handles concurrent startRun with storage latency and cleans up via dispose', async () => {
		const local = new MemoryStorageArea({}, 5)
		seedLocal(local)
		const sessionArea = new MemoryStorageArea({}, 5)
		const session = new SessionStore(sessionArea)
		const ctrl = controlledStream()
		const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
			init?.signal?.addEventListener('abort', () => ctrl.fail())
			return { ok: true, status: 200, statusText: 'OK', body: ctrl.stream } as unknown as Response
		}) as unknown as typeof fetch
		const coord = new Coordinator({ local, session, fetchImpl }, {})
		await coord.init()
		await session.setDraft(1, {
			input: { kind: 'text', text: 'Aussage', source: 'typed', edited: true },
			context: { enabled: false, text: '' },
			updatedAt: 1,
		})
		const results = await Promise.all([coord.startRun(1), coord.startRun(1), coord.startRun(1)])
		expect(results.filter((r) => r.ok)).toHaveLength(1)
		expect(results.filter((r) => !r.ok && r.code === 'RUN_ACTIVE')).toHaveLength(2)
		await waitFor(() => session.state.activeRun !== null)
		coord.dispose()
		expect(coord.hasActiveRun()).toBe(false)
		expect(sessionArea.data[KEYS.activeRun] ?? null).not.toBeUndefined()
	})
})
