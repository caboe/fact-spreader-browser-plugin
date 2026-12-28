import { describe, expect, it } from 'vitest'
import { parseStreamData, readStream, StreamParseError } from '../../src/lib/run/stream'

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
		const out = await collect(['event: x\n', ': ping\n', 'data: {"choices":[{"delta":{"content":"x"}}]}\n\n'], 'openai')
		expect(out.text).toBe('x')
	})

	it('throws StreamParseError on malformed data lines', () => {
		expect(() => parseStreamData('{kaputt', 'openai')).toThrow(StreamParseError)
	})
})
