import { test, expect } from '@playwright/test'
import { FakeProvider } from '../support/FakeProvider'
import * as h from './helpers'

test.describe('phase 2: provider pipeline against the fake provider', () => {
	test('model directory fetch, 24h cache, origin check and error classes', async () => {
		const provider = new FakeProvider()
		await provider.start()
		const { context, worker, extensionId } = await h.launchExtension()
		try {
			const page = await context.newPage()
			await page.goto(provider.baseUrl + '/test-page')
			const tabId = await h.getTabId(worker, provider.baseUrl)
			const popup = await h.openPopup(context, extensionId, tabId)
			const endpoint = h.makeEndpoint({ url: provider.baseUrl + '/v1/chat/completions' })
			await h.saveEndpoint(popup, endpoint)

			const first = (await h.send(popup, {
				type: 'listModels',
				endpointDraft: endpoint,
			})) as Record<string, unknown>
			expect(first).toMatchObject({ ok: true, models: ['fake-model', 'fake-model-2'] })
			expect(provider.countRequests('/v1/models')).toBe(1)

			const cached = (await h.send(popup, {
				type: 'listModels',
				endpointDraft: endpoint,
			})) as Record<string, unknown>
			expect(cached.ok).toBe(true)
			expect(provider.countRequests('/v1/models')).toBe(1)

			await h.send(popup, { type: 'listModels', endpointDraft: endpoint, force: true })
			expect(provider.countRequests('/v1/models')).toBe(2)

			const mismatch = (await h.send(popup, {
				type: 'listModels',
				endpointDraft: { ...endpoint, modelsUrl: 'https://evil.example/models' },
			})) as Record<string, unknown>
			expect(mismatch).toMatchObject({ ok: false, code: 'ORIGIN_MISMATCH' })
			expect(provider.countRequests('/v1/models')).toBe(2)

			const other = h.makeEndpoint({ id: 'e2', url: provider.baseUrl + '/v1/chat/completions' })
			for (const [status, code] of [
				[401, 'AUTH_FAILED'],
				[429, 'RATE_LIMITED'],
				[500, 'BAD_RESPONSE'],
			] as const) {
				provider.failStatus = status
				const result = (await h.send(popup, {
					type: 'listModels',
					endpointDraft: other,
				})) as Record<string, unknown>
				expect(result).toMatchObject({ ok: false, code })
			}
			provider.failStatus = null

			provider.routes.set('/v1/models', (_req, res) => provider.json(res, 200, { data: [] }))
			const empty = (await h.send(popup, { type: 'listModels', endpointDraft: other })) as Record<
				string,
				unknown
			>
			expect(empty).toMatchObject({ ok: false, code: 'EMPTY_LIST' })
		} finally {
			await context.close()
			await provider.stop()
		}
	})

	test('Anthropic and Gemini native streams finish', async () => {
		const provider = new FakeProvider()
		await provider.start()
		const { context, worker, extensionId } = await h.launchExtension()
		try {
			const page = await context.newPage()
			await page.goto(provider.baseUrl + '/test-page')
			const tabId = await h.getTabId(worker, provider.baseUrl)
			const popup = await h.openPopup(context, extensionId, tabId)

			const anthropic = h.makeEndpoint({
				id: 'anthropic-1',
				title: 'Anthropic',
				url: provider.baseUrl + '/v1/messages',
				apiType: 'anthropic',
				model: 'claude-x',
			})
			await h.saveEndpoint(popup, anthropic)
			await h.send(popup, {
				type: 'updateDraft',
				tabId,
				patch: { input: { kind: 'text', text: 'Prüfe das', source: 'typed', edited: true } },
			})
			await h.send(popup, { type: 'startRun', tabId })
			const anthropicRun = await h.waitForRunState(worker, tabId, ['FINISHED', 'ERROR'])
			expect(anthropicRun.state).toBe('FINISHED')
			expect(JSON.stringify(anthropicRun.result)).toContain('Anthropic antwortet.')

			const tested = (await h.send(popup, {
				type: 'testEndpoint',
				endpointDraft: anthropic,
			})) as Record<string, unknown>
			expect(tested).toMatchObject({ ok: true, model: 'claude-x' })

			const gemini = h.makeEndpoint({
				id: 'gemini-1',
				title: 'Gemini nativ',
				url: provider.baseUrl + '/v1beta/models/gemini-fake:streamGenerateContent',
				apiType: 'gemini',
				model: 'gemini-fake',
				canProcessVideo: true,
			})
			await h.saveEndpoint(popup, gemini)
			await h.send(popup, { type: 'startRun', tabId })
			const geminiRun = await h.waitForRunState(worker, tabId, ['FINISHED', 'ERROR'])
			expect(geminiRun.state).toBe('FINISHED')
			expect(JSON.stringify(geminiRun.result)).toContain('Gemini antwortet.')
			const geminiCalls = provider.requests.filter((r) =>
				r.url.startsWith('/v1beta/models/gemini-fake'),
			)
			expect(geminiCalls.length).toBeGreaterThan(0)
			const body = JSON.parse(geminiCalls[0].body)
			expect(body.systemInstruction.parts[0].text).toContain('Fact-Checking Expert')
			expect(JSON.stringify(body.contents)).toContain('Prüfe das')
		} finally {
			await context.close()
			await provider.stop()
		}
	})

	test('RAG runs before the provider call and turns errors into warnings; slow stream reaches STREAMING', async () => {
		const provider = new FakeProvider()
		await provider.start()
		const { context, worker, extensionId } = await h.launchExtension()
		try {
			const page = await context.newPage()
			await page.goto(provider.baseUrl + '/test-page')
			const tabId = await h.getTabId(worker, provider.baseUrl)
			const popup = await h.openPopup(context, extensionId, tabId)
			const endpoint = h.makeEndpoint({ url: provider.baseUrl + '/v1/chat/completions' })
			await h.saveEndpoint(popup, endpoint)
			await h.saveRag(popup, {
				list: [
					{
						id: 'r1',
						title: 'RAG',
						url: provider.baseUrl + '/rag/query',
						apiKey: '',
						mode: 'hybrid',
						top_k: 4,
					},
				],
			})
			await h.saveDefaults(popup, { useRag: true, ragEndpointIds: ['r1'] })
			await h.send(popup, {
				type: 'updateDraft',
				tabId,
				patch: { input: { kind: 'text', text: 'Welche Erde?', source: 'typed', edited: true } },
			})
			await h.send(popup, { type: 'startRun', tabId })
			const withRag = await h.waitForRunState(worker, tabId, ['FINISHED', 'ERROR'])
			expect(withRag.state).toBe('FINISHED')
			expect(provider.countRequests('/rag/query')).toBe(1)
			const chatCall = provider.requests.filter((r) => r.url === '/v1/chat/completions').pop()
			expect(chatCall?.body).toContain('RAG-Zusatzkontext')
			expect(JSON.stringify(withRag.result)).toContain('warnings')
			expect((withRag.result as { warnings: string[] }).warnings).toEqual([])

			await h.saveRag(popup, {
				list: [
					{
						id: 'r1',
						title: 'RAG',
						url: provider.baseUrl + '/rag/missing',
						apiKey: '',
						mode: 'hybrid',
						top_k: 4,
					},
				],
			})
			await h.send(popup, { type: 'startRun', tabId })
			const withWarning = await h.waitForRunState(worker, tabId, ['FINISHED', 'ERROR'])
			expect(withWarning.state).toBe('FINISHED')
			expect((withWarning.result as { warnings: string[] }).warnings.length).toBeGreaterThan(0)

			provider.routes.set('/v1/chat/completions', (_req, res) =>
				provider.sseSlow(
					res,
					[
						'data: {"choices":[{"delta":{"content":"a"}}]}\n\n',
						'data: {"choices":[{"delta":{"content":"b"}}]}\n\n',
						'data: [DONE]\n\n',
					],
					120,
				),
			)
			await h.send(popup, { type: 'startRun', tabId })
			const streaming = await h.waitForRunState(worker, tabId, ['STREAMING'])
			expect(streaming.state).toBe('STREAMING')
			const finished = await h.waitForRunState(worker, tabId, ['FINISHED'])
			expect(finished.state).toBe('FINISHED')
		} finally {
			await context.close()
			await provider.stop()
		}
	})
})
