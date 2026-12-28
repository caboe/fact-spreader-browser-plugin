import { describe, expect, it, vi } from 'vitest'
import { fetchModelList, modelsUrlFor, parseModelIds, sameOrigin, testEndpoint } from '../../src/lib/run/providers/models'

describe('modelsUrlFor', () => {
	it('derives the directory URL per api type', () => {
		expect(modelsUrlFor({ url: 'https://openrouter.ai/api/v1/chat/completions', apiType: 'openai' })).toBe('https://openrouter.ai/api/v1/models')
		expect(modelsUrlFor({ url: 'http://localhost:11434/v1/chat/completions', apiType: 'openai' })).toBe('http://localhost:11434/v1/models')
		expect(modelsUrlFor({ url: 'http://localhost:11434/api/chat', apiType: 'openai' })).toBe('http://localhost:11434/api/tags')
		expect(modelsUrlFor({ url: 'https://api.anthropic.com/v1/messages', apiType: 'anthropic' })).toBe('https://api.anthropic.com/v1/models')
		expect(modelsUrlFor({ url: 'https://generativelanguage.googleapis.com/v1beta/models/x:streamGenerateContent', apiType: 'gemini' })).toBe('https://generativelanguage.googleapis.com/v1beta/models')
	})

	it('uses a modelsUrl override and checks the origin', () => {
		const url = modelsUrlFor({ url: 'https://api.example.com/v1/chat/completions', apiType: 'openai', modelsUrl: 'https://models.example.com/list' })
		expect(url).toBe('https://models.example.com/list')
		expect(sameOrigin('https://api.example.com/v1', 'https://api.example.com/list')).toBe(true)
		expect(sameOrigin('https://api.example.com/v1', 'https://evil.example.org/list')).toBe(false)
	})
})

describe('listModels', () => {
	it('parses OpenAI, Anthropic, Gemini and Ollama directories', () => {
		expect(parseModelIds('openai', { data: [{ id: 'a' }, { id: 'b' }] })).toEqual(['a', 'b'])
		expect(parseModelIds('anthropic', { data: [{ id: 'claude' }] })).toEqual(['claude'])
		expect(parseModelIds('gemini', { models: [{ name: 'models/g1', supportedGenerationMethods: ['generateContent'] }, { name: 'models/e1', supportedGenerationMethods: ['embedContent'] }] })).toEqual(['g1'])
		expect(parseModelIds('openai', { models: [{ name: 'llama3' }] })).toEqual(['llama3'])
	})

	it('returns ORIGIN_MISMATCH without a request for a foreign modelsUrl', async () => {
		const fetchImpl = vi.fn()
		const result = await fetchModelList({ url: 'https://api.example.com/v1/chat/completions', apiType: 'openai', apiKey: 'k', modelsUrl: 'https://evil.example/list' }, fetchImpl as unknown as typeof fetch)
		expect(result).toMatchObject({ ok: false, code: 'ORIGIN_MISMATCH' })
		expect(fetchImpl).not.toHaveBeenCalled()
	})

	it('reports EMPTY_LIST, AUTH_FAILED and NETWORK', async () => {
		const url = 'https://api.example.com/v1/chat/completions'
		const empty = await fetchModelList({ url, apiType: 'openai', apiKey: 'k' }, (async () => new Response('{"data":[]}', { status: 200 })) as unknown as typeof fetch)
		expect(empty).toMatchObject({ ok: false, code: 'EMPTY_LIST' })
		const auth = await fetchModelList({ url, apiType: 'openai', apiKey: 'k' }, (async () => new Response('{}', { status: 401 })) as unknown as typeof fetch)
		expect(auth).toMatchObject({ ok: false, code: 'AUTH_FAILED' })
		const network = await fetchModelList({ url, apiType: 'openai', apiKey: 'k' }, (async () => { throw new TypeError('x') }) as unknown as typeof fetch)
		expect(network).toMatchObject({ ok: false, code: 'NETWORK' })
	})

	it('lists models with a successful response', async () => {
		const fetchImpl = vi.fn(async () => new Response('{"data":[{"id":"m1"},{"id":"m2"}]}', { status: 200 })) as unknown as typeof fetch
		const result = await fetchModelList({ url: 'https://api.example.com/v1/chat/completions', apiType: 'openai', apiKey: 'k' }, fetchImpl)
		expect(result).toMatchObject({ ok: true, models: ['m1', 'm2'] })
	})

	it('testEndpoint returns model and latency, aborts after first fragment', async () => {
		const body = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Hallo"}}]}\n\n'))
			},
		})
		const fetchImpl = vi.fn(async () => ({ ok: true, status: 200, body }) as unknown as Response) as unknown as typeof fetch
		const result = await testEndpoint({ url: 'https://api.example.com/v1/chat/completions', model: 'm', apiKey: 'k', apiType: 'openai', rolePlacement: 'system' }, fetchImpl)
		expect(result).toMatchObject({ ok: true, model: 'm' })
		if (result.ok) expect(result.latencyMs).toBeGreaterThanOrEqual(0)
	})
})
