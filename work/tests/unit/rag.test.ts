import { describe, expect, it, vi } from 'vitest'
import { Coordinator } from '../../src/lib/run/coordinator'
import { extractRagText, ragRequestInit, testRagEndpoint } from '../../src/lib/run/rag'
import { isProtocolRequest, isUiRequest } from '../../src/lib/messages/protocol'
import { SessionStore } from '../../src/lib/storage/session'
import { MemoryStorageArea } from '../support/MemoryStorageArea'
import { KEYS, defaultDefaults } from '../../src/lib/model/schema'

function sseBody(text: string): ReadableStream<Uint8Array> {
	const encoder = new TextEncoder()
	return new ReadableStream({
		start(controller) {
			controller.enqueue(
				encoder.encode('data: {"choices":[{"delta":{"content":"' + text + '"}}]}\n\n'),
			)
			controller.enqueue(encoder.encode('data: [DONE]\n\n'))
			controller.close()
		},
	})
}

async function setupWithRag(ragUrl: string) {
	const local = new MemoryStorageArea()
	local.data[KEYS.endpoints] = {
		selectedId: 'e1',
		lastUsedId: 'e1',
		list: [
			{
				id: 'e1',
				title: 'T',
				url: 'https://api.example.com/v1/chat/completions',
				apiKey: 'k',
				model: 'm',
				models: null,
				modelMode: 'manual',
				canProcessImages: true,
				canProcessVideo: false,
				rolePlacement: 'system',
				apiType: 'openai',
			},
		],
	}
	local.data[KEYS.roles] = { custom: [], overrides: {} }
	local.data[KEYS.defaults] = { ...defaultDefaults(), useRag: true, ragEndpointIds: ['r1'] }
	local.data[KEYS.ragEndpoints] = {
		list: [{ id: 'r1', title: 'Wissen', url: ragUrl, apiKey: 'rk', mode: 'hybrid', top_k: 3 }],
	}
	local.data[KEYS.ui] = { hasSeenIntroduction: true }
	local.data[KEYS.meta] = { schemaVersion: 6, migratedFrom: null, migratedAt: 1 }
	const session = new SessionStore(new MemoryStorageArea())
	const calls: { url: string; init?: RequestInit }[] = []
	const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
		calls.push({ url: String(url), init })
		if (String(url).includes('/rag/query')) {
			return new Response(JSON.stringify({ response: 'RAG-Kontext' }), { status: 200 })
		}
		return new Response(sseBody('Antwort'), { status: 200 })
	}) as unknown as typeof fetch
	const coord = new Coordinator({ local, session, fetchImpl }, {})
	await coord.init()
	await session.setDraft(1, {
		input: { kind: 'text', text: 'Welche Erde?', source: 'typed', edited: false },
		context: { enabled: false, text: '' },
		updatedAt: 1,
	})
	return { coord, session, calls }
}

async function waitFor(predicate: () => boolean, timeout = 3000): Promise<void> {
	const start = Date.now()
	while (!predicate()) {
		if (Date.now() - start > timeout) throw new Error('timeout')
		await new Promise((resolve) => setTimeout(resolve, 5))
	}
}

describe('RAG stage', () => {
	it('runs before the chat call and prepends the returned context', async () => {
		const { coord, session, calls } = await setupWithRag('https://rag.example.com/rag/query')
		await coord.startRun(1)
		await waitFor(() => session.getDraft(1)?.result?.state === 'FINISHED')
		expect(calls.length).toBe(2)
		expect(calls[0].url).toBe('https://rag.example.com/rag/query')
		expect(JSON.parse(String(calls[0].init?.body))).toEqual({
			query: 'Welche Erde?',
			mode: 'hybrid',
			top_k: 3,
		})
		expect((calls[0].init?.headers as Record<string, string>)['X-API-Key']).toBe('rk')
		expect(String(calls[1].init?.body)).toContain('RAG-Kontext')
		expect(session.getDraft(1)?.result?.warnings).toEqual([])
	})

	it('turns RAG failures into warnings and still finishes', async () => {
		const local = new MemoryStorageArea()
		local.data[KEYS.endpoints] = {
			selectedId: 'e1',
			lastUsedId: 'e1',
			list: [
				{
					id: 'e1',
					title: 'T',
					url: 'https://api.example.com/v1/chat/completions',
					apiKey: 'k',
					model: 'm',
					models: null,
					modelMode: 'manual',
					canProcessImages: true,
					canProcessVideo: false,
					rolePlacement: 'system',
					apiType: 'openai',
				},
			],
		}
		local.data[KEYS.roles] = { custom: [], overrides: {} }
		local.data[KEYS.defaults] = { ...defaultDefaults(), useRag: true, ragEndpointIds: ['r1'] }
		local.data[KEYS.ragEndpoints] = {
			list: [
				{
					id: 'r1',
					title: 'Wissen',
					url: 'https://rag.example.com/rag/query',
					apiKey: '',
					mode: 'hybrid',
					top_k: 3,
				},
			],
		}
		local.data[KEYS.ui] = { hasSeenIntroduction: true }
		local.data[KEYS.meta] = { schemaVersion: 6, migratedFrom: null, migratedAt: 1 }
		const session = new SessionStore(new MemoryStorageArea())
		const fetchImpl = vi.fn(async (url: string | URL | Request) => {
			if (String(url).includes('/rag/query')) return new Response('nope', { status: 500 })
			return new Response(sseBody('Antwort'), { status: 200 })
		}) as unknown as typeof fetch
		const coord = new Coordinator({ local, session, fetchImpl }, {})
		await coord.init()
		await session.setDraft(1, {
			input: { kind: 'text', text: 'Welche Erde?', source: 'typed', edited: false },
			context: { enabled: false, text: '' },
			updatedAt: 1,
		})
		await coord.startRun(1)
		await waitFor(() => session.getDraft(1)?.result?.state === 'FINISHED')
		expect(session.getDraft(1)?.result?.warnings.length).toBe(1)
		expect(session.getDraft(1)?.result?.text).toBe('Antwort')
	})
})

describe('RAG endpoint selection in fact checks', () => {
	async function setupSelection(defaultsPatch: Partial<ReturnType<typeof defaultDefaults>>) {
		const local = new MemoryStorageArea()
		local.data[KEYS.endpoints] = {
			selectedId: 'e1',
			lastUsedId: 'e1',
			list: [
				{
					id: 'e1',
					title: 'T',
					url: 'https://api.example.com/v1/chat/completions',
					apiKey: 'k',
					model: 'm',
					models: null,
					modelMode: 'manual',
					canProcessImages: true,
					canProcessVideo: false,
					rolePlacement: 'system',
					apiType: 'openai',
				},
			],
		}
		local.data[KEYS.roles] = { custom: [], overrides: {} }
		local.data[KEYS.defaults] = { ...defaultDefaults(), ...defaultsPatch }
		local.data[KEYS.ragEndpoints] = {
			list: [
				{
					id: 'r-new',
					title: 'Wissen',
					url: 'https://rag.example.com/rag/query',
					apiKey: '',
					mode: 'naive',
					top_k: 4,
				},
			],
		}
		local.data[KEYS.ui] = { hasSeenIntroduction: true }
		local.data[KEYS.meta] = { schemaVersion: 6, migratedFrom: null, migratedAt: 1 }
		const session = new SessionStore(new MemoryStorageArea())
		const calls: { url: string; init?: RequestInit }[] = []
		const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
			calls.push({ url: String(url), init })
			if (String(url).includes('/rag/query')) {
				return new Response(JSON.stringify({ response: 'Neues RAG-Wissen' }), { status: 200 })
			}
			return new Response(sseBody('Antwort'), { status: 200 })
		}) as unknown as typeof fetch
		const coord = new Coordinator({ local, session, fetchImpl }, {})
		await coord.init()
		await session.setDraft(2, {
			input: { kind: 'text', text: 'Ist die Erde rund?', source: 'typed', edited: false },
			context: { enabled: false, text: '' },
			updatedAt: 1,
		})
		return { coord, session, calls }
	}

	it('queries configured RAG endpoints even when defaults.ragEndpointIds is empty', async () => {
		const { coord, session, calls } = await setupSelection({ useRag: true, ragEndpointIds: [] })
		try {
			await coord.startRun(2)
			await waitFor(() => session.getDraft(2)?.result?.state === 'FINISHED')
			expect(calls).toHaveLength(2)
			expect(calls[0].url).toBe('https://rag.example.com/rag/query')
			expect(String(calls[1].init?.body)).toContain('Neues RAG-Wissen')
			expect(session.getDraft(2)?.result?.warnings).toEqual([])
		} finally {
			coord.dispose()
		}
	})

	it('skips RAG when useRag is false', async () => {
		const { coord, session, calls } = await setupSelection({
			useRag: false,
			ragEndpointIds: ['r-new'],
		})
		try {
			await coord.startRun(2)
			await waitFor(() => session.getDraft(2)?.result?.state === 'FINISHED')
			expect(calls).toHaveLength(1)
			expect(calls[0].url).toBe('https://api.example.com/v1/chat/completions')
		} finally {
			coord.dispose()
		}
	})
})

describe('testRagEndpoint', () => {
	const draft = {
		url: 'https://rag.example.com/query',
		apiKey: 'secret',
		mode: 'hybrid' as const,
		top_k: 3,
	}

	it('is accepted as a UI protocol request', () => {
		const req = { type: 'testRagEndpoint', ragDraft: draft }
		expect(isProtocolRequest(req)).toBe(true)
		if (isProtocolRequest(req)) expect(isUiRequest(req)).toBe(true)
	})

	it('posts a test query with X-API-Key and returns latency and preview', async () => {
		const fetchImpl = vi.fn(
			async () =>
				new Response(JSON.stringify({ response: 'Beispielwissen aus dem Graphen' }), {
					status: 200,
					headers: { 'content-type': 'application/json' },
				}),
		) as unknown as typeof fetch
		const result = await testRagEndpoint(draft, fetchImpl)
		expect(result.ok).toBe(true)
		if (result.ok) {
			expect(result.chars).toBe('Beispielwissen aus dem Graphen'.length)
			expect(result.preview).toContain('Beispielwissen')
		}
		const init = (fetchImpl as unknown as { mock: { calls: [string, RequestInit][] } }).mock
			.calls[0][1]
		expect((init.headers as Record<string, string>)['X-API-Key']).toBe('secret')
		expect(JSON.parse(String(init.body))).toEqual({ query: 'test query', mode: 'hybrid', top_k: 3 })
	})

	it('omits X-API-Key when no key is configured', async () => {
		const fetchImpl = vi.fn(
			async () => new Response(JSON.stringify({ response: 'ok' }), { status: 200 }),
		) as unknown as typeof fetch
		await testRagEndpoint({ ...draft, apiKey: '' }, fetchImpl)
		const init = (fetchImpl as unknown as { mock: { calls: [string, RequestInit][] } }).mock
			.calls[0][1]
		expect('X-API-Key' in (init.headers as Record<string, string>)).toBe(false)
	})

	it('maps 401 to AUTH_FAILED and includes HTTP status detail', async () => {
		const fetchImpl = vi.fn(
			async () => new Response('unauthorized', { status: 401, statusText: 'Unauthorized' }),
		) as unknown as typeof fetch
		const result = await testRagEndpoint(draft, fetchImpl)
		expect(result).toMatchObject({ ok: false, code: 'AUTH_FAILED' })
		if (!result.ok) expect(result.detail).toContain('401')
	})

	it('reports non-401 HTTP errors with status detail', async () => {
		const fetchImpl = vi.fn(
			async () => new Response('not found', { status: 404, statusText: 'Not Found' }),
		) as unknown as typeof fetch
		const result = await testRagEndpoint(draft, fetchImpl)
		expect(result).toMatchObject({ ok: false, code: 'HTTP_ERROR' })
		if (!result.ok) expect(result.detail).toContain('404')
	})

	it('flags HTML responses so a wrong base URL is not mistaken for a working RAG endpoint', async () => {
		const fetchImpl = vi.fn(
			async () =>
				new Response('<!doctype html><html><body>LightRAG</body></html>', {
					status: 200,
					headers: { 'content-type': 'text/html; charset=utf-8' },
				}),
		) as unknown as typeof fetch
		const result = await testRagEndpoint({ ...draft, url: 'http://localhost:9621' }, fetchImpl)
		expect(result.ok).toBe(false)
		if (!result.ok) {
			expect(result.code).toBe('BAD_RESPONSE')
			expect(result.detail).toContain('HTML')
		}
	})

	it('returns NETWORK when fetch throws and BAD_RESPONSE for invalid URLs', async () => {
		const failing = vi.fn(async () => {
			throw new TypeError('Failed to fetch')
		}) as unknown as typeof fetch
		const net = await testRagEndpoint(draft, failing)
		expect(net).toMatchObject({ ok: false, code: 'NETWORK' })
		expect(await testRagEndpoint({ ...draft, url: 'not-a-url' }, failing)).toMatchObject({
			ok: false,
			code: 'BAD_RESPONSE',
		})
		expect(
			await testRagEndpoint({ ...draft, url: 'ftp://example.com/query' }, failing),
		).toMatchObject({ ok: false, code: 'BAD_RESPONSE' })
	})
})

describe('uniform LightRAG /query contract across servers', () => {
	const draft = {
		url: 'https://fs.example.com/query',
		apiKey: '  fc_live_secret  ',
		mode: 'hybrid' as const,
		top_k: 5,
	}

	it('posts { query, mode, top_k } with trimmed X-API-Key to the configured URL', async () => {
		const fetchImpl = vi.fn(
			async () => new Response(JSON.stringify({ response: 'Passage context' }), { status: 200 }),
		) as unknown as typeof fetch
		const result = await testRagEndpoint(draft, fetchImpl, { query: 'x'.repeat(3000) })
		expect(result.ok).toBe(true)
		const call = (fetchImpl as unknown as { mock: { calls: [string, RequestInit][] } }).mock
			.calls[0]
		expect(call[0]).toBe('https://fs.example.com/query')
		const headers = call[1].headers as Record<string, string>
		expect(headers['X-API-Key']).toBe('fc_live_secret')
		expect('Authorization' in headers).toBe(false)
		expect(JSON.parse(String(call[1].body))).toEqual({
			query: 'x'.repeat(3000),
			mode: 'hybrid',
			top_k: 5,
		})
		expect(ragRequestInit(draft, 'hi', new AbortController().signal).method).toBe('POST')
	})

	it('extracts response text and falls back to clean passages when documents are returned', () => {
		expect(extractRagText({ response: 'direkt' })).toBe('direkt')
		const text = extractRagText({
			documents: [
				{
					document: { id: 'doc_secret', title: 'Bericht', publisher: 'Institut', license: 'CC-BY' },
					chunks: [{ content: 'Mieten stiegen.' }, { content: 'Einkommen nicht.' }],
				},
			],
		})
		expect(text).toContain('Mieten stiegen.')
		expect(text).toContain('Einkommen nicht.')
		expect(text).not.toContain('doc_secret')
		expect(text).not.toContain('CC-BY')
	})

	it('includes the server problem detail on 403 so missing permissions are visible', async () => {
		const fetchImpl = vi.fn(
			async () =>
				new Response(
					JSON.stringify({
						status: 403,
						code: 'permission_denied',
						detail: 'The credential needs search:use.',
					}),
					{
						status: 403,
						statusText: 'Forbidden',
						headers: { 'content-type': 'application/problem+json' },
					},
				),
		) as unknown as typeof fetch
		const result = await testRagEndpoint(draft, fetchImpl)
		expect(result).toMatchObject({ ok: false, code: 'AUTH_FAILED' })
		if (!result.ok) {
			expect(result.detail).toContain('HTTP 403')
			expect(result.detail).toContain('The credential needs search:use.')
		}
	})
})
