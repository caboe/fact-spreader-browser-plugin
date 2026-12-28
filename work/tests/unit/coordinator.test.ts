import { describe, expect, it, vi } from 'vitest'
import { Coordinator } from '../../src/lib/run/coordinator'
import { SessionStore } from '../../src/lib/storage/session'
import { MemoryStorageArea } from '../support/MemoryStorageArea'
import { KEYS, defaultDefaults } from '../../src/lib/model/schema'
import type { Endpoint } from '../../src/lib/model/types'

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
	let counter = 0
	const coord = new Coordinator(
		{ local, session, fetchImpl, now: () => Date.now(), newId: () => 'run-' + ++counter },
		{},
	)
	await coord.init()
	await session.setDraft(1, {
		input: { kind: 'text', text: 'Die Erde ist flach', source: 'typed', edited: false },
		context: { enabled: false, text: '' },
		updatedAt: 1,
	})
	return { coord, session, local }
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
			sseResponse(['data: {"choices":[{"delta":{"content":"ok"}}]}\n\n']),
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
