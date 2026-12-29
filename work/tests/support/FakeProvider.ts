import http from 'node:http'

export interface RecordedRequest {
	method: string
	url: string
	headers: http.IncomingHttpHeaders
	body: string
}

export type FakeRoute = (req: http.IncomingMessage, res: http.ServerResponse, body: string) => void

/**
 * Local stand-in for every provider shape used by the extension (OpenAI
 * compatible, Anthropic, Gemini native, Ollama tags, RAG). No real key needed.
 */
export class FakeProvider {
	server: http.Server | null = null
	port = 0
	requests: RecordedRequest[] = []
	routes = new Map<string, FakeRoute>()
	failStatus: number | null = null
	delayMs = 0

	async start(): Promise<string> {
		this.server = http.createServer((req, res) => {
			const chunks: Buffer[] = []
			req.on('data', (chunk: Buffer) => chunks.push(chunk))
			req.on('end', () => {
				const body = Buffer.concat(chunks).toString('utf8')
				const url = new URL(req.url ?? '/', 'http://127.0.0.1')
				this.requests.push({
					method: req.method ?? 'GET',
					url: url.pathname,
					headers: req.headers,
					body,
				})
				if (this.failStatus !== null) {
					res.writeHead(this.failStatus, { 'content-type': 'application/json' })
					res.end(JSON.stringify({ error: 'fake failure' }))
					return
				}
				const route = this.routes.get(url.pathname)
				if (route) {
					route(req, res, body)
					return
				}
				this.defaultRoute(url, res)
			})
		})
		await new Promise<void>((resolve) => this.server!.listen(0, '127.0.0.1', resolve))
		const address = this.server.address()
		this.port = typeof address === 'object' && address ? address.port : 0
		return this.baseUrl
	}

	get baseUrl(): string {
		return 'http://127.0.0.1:' + this.port
	}

	private defaultRoute(url: URL, res: http.ServerResponse): void {
		const path = url.pathname
		if (path === '/test-page') {
			res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
			res.end(
				'<!doctype html><html><head><title>Testseite</title></head><body><p id="claim">Die Erde ist rund.</p><img id="pic" src="/test-image.png" alt="Testbild" width="10" height="10"></body></html>',
			)
			return
		}
		if (path === '/test-image.png') {
			const png = Buffer.from(
				'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
				'base64',
			)
			res.writeHead(200, {
				'content-type': 'image/png',
				'content-length': png.length,
				'access-control-allow-origin': '*',
			})
			res.end(png)
			return
		}
		if (path === '/v1/chat/completions') {
			this.sse(res, [
				'data: {"choices":[{"delta":{"content":"Das ist "}}]}\n\n',
				'data: {"choices":[{"delta":{"content":"die Antwort."}}]}\n\n',
				'data: [DONE]\n\n',
			])
			return
		}
		if (path === '/v1/messages') {
			this.sse(res, [
				'data: {"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"kurz nachgedacht"}}\n\n',
				'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Anthropic antwortet."}}\n\n',
				'data: {"type":"message_stop"}\n\n',
			])
			return
		}
		if (path.startsWith('/v1beta/models/') && path.endsWith(':streamGenerateContent')) {
			this.sse(res, [
				'data: {"candidates":[{"content":{"parts":[{"text":"Gemini "}]}}]}\n\n',
				'data: {"candidates":[{"content":{"parts":[{"text":"antwortet."}]},"finishReason":"STOP"}]}\n\n',
			])
			return
		}
		if (path === '/v1/models') {
			this.json(res, 200, { data: [{ id: 'fake-model' }, { id: 'fake-model-2' }] })
			return
		}
		if (path === '/api/tags') {
			this.json(res, 200, { models: [{ name: 'llama3' }] })
			return
		}
		if (path === '/v1beta/models') {
			this.json(res, 200, {
				models: [
					{ name: 'models/gemini-fake', supportedGenerationMethods: ['generateContent'] },
					{ name: 'models/embed-fake', supportedGenerationMethods: ['embedContent'] },
				],
			})
			return
		}
		if (path === '/rag/query') {
			this.json(res, 200, { response: 'RAG-Zusatzkontext' })
			return
		}
		this.json(res, 404, { error: 'not found' })
	}

	json(res: http.ServerResponse, status: number, data: unknown): void {
		res.writeHead(status, {
			'content-type': 'application/json',
			'access-control-allow-origin': '*',
		})
		res.end(JSON.stringify(data))
	}

	sse(res: http.ServerResponse, chunks: string[]): void {
		res.writeHead(200, {
			'content-type': 'text/event-stream',
			'cache-control': 'no-cache',
			'access-control-allow-origin': '*',
		})
		for (const chunk of chunks) res.write(chunk)
		res.end()
	}

	sseSlow(res: http.ServerResponse, chunks: string[], delayMs: number): void {
		res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
		let index = 0
		const timer = setInterval(() => {
			if (index >= chunks.length) {
				clearInterval(timer)
				res.end()
				return
			}
			res.write(chunks[index++])
		}, delayMs)
		res.on('close', () => clearInterval(timer))
	}

	countRequests(path?: string): number {
		return path ? this.requests.filter((r) => r.url === path).length : this.requests.length
	}

	async stop(): Promise<void> {
		if (!this.server) return
		await new Promise<void>((resolve) => this.server!.close(() => resolve()))
		this.server = null
	}
}
