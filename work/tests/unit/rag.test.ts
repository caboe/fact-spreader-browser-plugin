import { describe, expect, it, vi } from 'vitest'
import { Coordinator } from '../../src/lib/run/coordinator'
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
