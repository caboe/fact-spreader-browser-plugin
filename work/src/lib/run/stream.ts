import type { ApiType } from '../model/types'

export interface StreamDelta {
	text?: string
	reasoning?: string
}

export class StreamParseError extends Error {
	constructor(message: string) {
		super(message)
		this.name = 'StreamParseError'
	}
}

type Parsed = StreamDelta | 'done' | null

function pickString(value: unknown): string | undefined {
	return typeof value === 'string' && value.length > 0 ? value : undefined
}

export function parseStreamData(data: string, apiType: ApiType): Parsed {
	const trimmed = data.trim()
	if (!trimmed) return null
	if (trimmed === '[DONE]') return 'done'

	let json: unknown
	try {
		json = JSON.parse(trimmed)
	} catch {
		throw new StreamParseError('Malformed stream event')
	}
	if (typeof json !== 'object' || json === null) return null

	if (apiType === 'anthropic') {
		const event = json as Record<string, unknown>
		if (event.type === 'content_block_delta' && typeof event.delta === 'object' && event.delta) {
			const delta = event.delta as Record<string, unknown>
			if (delta.type === 'text_delta') {
				const text = pickString(delta.text)
				return text ? { text } : null
			}
			if (delta.type === 'thinking_delta') {
				const reasoning = pickString(delta.thinking)
				return reasoning ? { reasoning } : null
			}
		}
		if (event.type === 'content_block_start' && typeof event.content_block === 'object' && event.content_block) {
			const block = event.content_block as Record<string, unknown>
			const text = pickString(block.text)
			if (text) return { text }
		}
		return null
	}

	if (apiType === 'gemini') {
		const root = json as Record<string, unknown>
		const candidates = Array.isArray(root.candidates) ? root.candidates : []
		let text = ''
		let reasoning = ''
		for (const candidate of candidates) {
			const content = (candidate as Record<string, unknown>)?.content as Record<string, unknown> | undefined
			const parts = Array.isArray(content?.parts) ? (content.parts as unknown[]) : []
			for (const part of parts) {
				const p = part as Record<string, unknown>
				const value = pickString(p.text)
				if (!value) continue
				if (p.thought === true) reasoning += value
				else text += value
			}
		}
		const delta: StreamDelta = {}
		if (text) delta.text = text
		if (reasoning) delta.reasoning = reasoning
		return delta.text || delta.reasoning ? delta : null
	}

	// OpenAI-compatible (including Ollama's OpenAI endpoint and the OpenAI-style
	// Gemini endpoint) and Ollama's native /api/chat JSON lines.
	const root = json as Record<string, unknown>
	const choices = Array.isArray(root.choices) ? root.choices : []
	let text = ''
	let reasoning = ''
	for (const choice of choices) {
		const c = choice as Record<string, unknown>
		const delta = (c.delta ?? c.message) as Record<string, unknown> | undefined
		if (delta) {
			text += pickString(delta.content) ?? ''
			reasoning += pickString(delta.reasoning_content) ?? pickString(delta.reasoning) ?? pickString(delta.thinking) ?? ''
		}
		const finish = c.finish_reason
		if (typeof finish === 'string' && finish.length > 0 && c.done === true) return 'done'
	}
	if (!text && typeof root.message === 'object' && root.message) {
		const message = root.message as Record<string, unknown>
		text += pickString(message.content) ?? ''
		reasoning += pickString(message.thinking) ?? ''
	}
	if (!text && typeof root.response === 'string') text = root.response
	const out: StreamDelta = {}
	if (text) out.text = text
	if (reasoning) out.reasoning = reasoning
	if (root.done === true && !text) return 'done'
	return out.text || out.reasoning ? out : null
}

/**
 * Reads an SSE (or Ollama NDJSON) body line by line and reports text/reasoning
 * deltas. A malformed data line throws StreamParseError (mapped to BAD_RESPONSE).
 */
export async function readStream(
	body: ReadableStream<Uint8Array>,
	apiType: ApiType,
	onDelta: (delta: StreamDelta) => void,
): Promise<void> {
	const reader = body.getReader()
	const decoder = new TextDecoder()
	let buffer = ''
	try {
		for (;;) {
			const step = await reader.read()
			if (step.done) break
			buffer += decoder.decode(step.value, { stream: true })
			let newline = buffer.indexOf('\n')
			while (newline >= 0) {
				const line = buffer.slice(0, newline).trim()
				buffer = buffer.slice(newline + 1)
				newline = buffer.indexOf('\n')
				if (!line) continue
				let data: string | null = null
				if (line.startsWith('data:')) data = line.slice(5).trim()
				else if (line.startsWith('{')) data = line
				if (data === null || data === '') continue
				const parsed = parseStreamData(data, apiType)
				if (parsed === 'done') return
				if (parsed) onDelta(parsed)
			}
		}
		const tail = buffer.trim()
		if (tail) {
			if (tail.startsWith('data:')) {
				const parsed = parseStreamData(tail.slice(5), apiType)
				if (parsed !== 'done' && parsed) onDelta(parsed)
			} else if (tail.startsWith('{')) {
				const parsed = parseStreamData(tail, apiType)
				if (parsed !== 'done' && parsed) onDelta(parsed)
			}
		}
	} finally {
		reader.releaseLock()
	}
}
