import { describe, expect, it } from 'vitest'
import {
	parseStreamData,
	readStream,
	StreamParseError,
	StreamProviderError,
} from '../../src/lib/run/stream'

async function collect(chunks: string[], apiType: 'openai' | 'anthropic' | 'gemini') {
	const encoder = new TextEncoder()
	const body = new ReadableStream<Uint8Array>({
		start(controller) {
			for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
			controller.close()
		},
	})
	let text = ''
	let reasoning = ''
	await readStream(body, apiType, (delta) => {
		text += delta.text ?? ''
		reasoning += delta.reasoning ?? ''
	})
	return { text, reasoning }
}

describe('stream parser', () => {
	it('parses OpenAI-compatible SSE, including reasoning', async () => {
		const out = await collect(
			[
				'data: {"choices":[{"delta":{"content":"Hallo "}}]}\n\n',
				'data: {"choices":[{"delta":{"reasoning_content":"weil","content":"Welt"}}]}\n\n',
				'data: [DONE]\n\n',
			],
			'openai',
		)
		expect(out.text).toBe('Hallo Welt')
		expect(out.reasoning).toBe('weil')
	})

	it('parses Anthropic text_delta and thinking_delta', async () => {
		const out = await collect(
			[
				'data: {"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"denk"}}\n\n',
				'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Antwort"}}\n\n',
				'data: {"type":"message_stop"}\n\n',
			],
			'anthropic',
		)
		expect(out.text).toBe('Antwort')
		expect(out.reasoning).toBe('denk')
	})

	it('parses Gemini native parts and thought flag', async () => {
		const out = await collect(
			[
				'data: {"candidates":[{"content":{"parts":[{"text":"a"},{"text":"denken","thought":true},{"text":"b"}]}}]}\n\n',
			],
			'gemini',
		)
		expect(out.text).toBe('ab')
		expect(out.reasoning).toBe('denken')
	})

	it('parses Ollama NDJSON lines', async () => {
		const out = await collect(
			['{"message":{"content":"Ol"}}\n', '{"message":{"content":"la"}}\n', '{"done":true}\n'],
			'openai',
		)
		expect(out.text).toBe('Olla')
	})

	it('ignores comments and other SSE fields', async () => {
		const out = await collect(
			['event: x\n', ': ping\n', 'data: {"choices":[{"delta":{"content":"x"}}]}\n\n'],
			'openai',
		)
		expect(out.text).toBe('x')
	})

	it('throws StreamParseError on malformed data lines', () => {
		expect(() => parseStreamData('{kaputt', 'openai')).toThrow(StreamParseError)
	})

	it('throws StreamProviderError with the provider message on OpenAI, Anthropic and Gemini error events', async () => {
		await expect(
			collect(
				[
					'data: {"choices":[{"delta":{"content":"teil"}}]}\n\n',
					'data: {"error":{"message":"Overloaded upstream","code":529}}\n\n',
				],
				'openai',
			),
		).rejects.toThrow('Overloaded upstream')

		await expect(
			collect(
				[
					'event: error\ndata: {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}\n\n',
				],
				'anthropic',
			),
		).rejects.toThrow(StreamProviderError)

		await expect(
			collect(['data: {"error":{"code":400,"message":"API key not valid"}}\n\n'], 'gemini'),
		).rejects.toThrow('API key not valid')
	})

	it('reports finish_reason length and cancels the reader on early terminal markers', async () => {
		let cancelled = false
		const encoder = new TextEncoder()
		const body = new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(
					encoder.encode(
						'data: {"choices":[{"delta":{"content":"kurz"},"finish_reason":"length"}]}\n\n',
					),
				)
			},
			cancel() {
				cancelled = true
			},
		})
		let text = ''
		const summary = await readStream(body, 'openai', (d) => (text += d.text ?? ''))
		expect(text).toBe('kurz')
		expect(summary).toEqual({ finishReason: 'length', completed: true })
		expect(cancelled).toBe(true)
	})

	it('marks EOF without terminal event as incomplete and message_stop as complete', async () => {
		const eof = await collect(['data: {"choices":[{"delta":{"content":"halb"}}]}\n\n'], 'openai')
		expect(eof.text).toBe('halb')

		const stream = (chunks: string[]) => {
			const enc = new TextEncoder()
			return new ReadableStream<Uint8Array>({
				start(controller) {
					for (const c of chunks) controller.enqueue(enc.encode(c))
					controller.close()
				},
			})
		}
		const incomplete = await readStream(
			stream(['data: {"choices":[{"delta":{"content":"halb"}}]}\n\n']),
			'openai',
			() => {},
		)
		expect(incomplete.completed).toBe(false)

		const stop = await readStream(
			stream(['data: {"type":"message_stop"}\n\n']),
			'anthropic',
			() => {},
		)
		expect(stop.completed).toBe(true)
	})
})

describe('byte-level chunk boundaries', () => {
	it('parses identical output when split at every byte boundary (UTF-8 multi-byte + CRLF)', async () => {
		const full =
			'data: {"choices":[{"delta":{"content":"Äpfel, Öl und € 🌍"}}]}\r\n\r\n' +
			'data: {"choices":[{"delta":{"reasoning":"Gründe: hübsch"}}]}\r\n\r\n' +
			'data: [DONE]\r\n\r\n'
		const bytes = new TextEncoder().encode(full)
		for (let size = 1; size <= 19; size++) {
			const chunks: Uint8Array[] = []
			for (let i = 0; i < bytes.length; i += size) chunks.push(bytes.slice(i, i + size))
			const body = new ReadableStream<Uint8Array>({
				start(c) {
					for (const ch of chunks) c.enqueue(ch)
					c.close()
				},
			})
			let text = ''
			let reasoning = ''
			const summary = await readStream(body, 'openai', (d) => {
				text += d.text ?? ''
				reasoning += d.reasoning ?? ''
			})
			expect(text, 'chunk size ' + size).toBe('Äpfel, Öl und € 🌍')
			expect(reasoning, 'chunk size ' + size).toBe('Gründe: hübsch')
			expect(summary.completed).toBe(true)
		}
	})
})
