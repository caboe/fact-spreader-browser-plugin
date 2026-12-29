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

/** Provider reported an error inside an HTTP 200 stream body; message is user-displayable detail. */
export class StreamProviderError extends StreamParseError {
	constructor(message: string) {
		super(message)
		this.name = 'StreamProviderError'
	}
}

export interface StreamSummary {
	finishReason?: string
	/** True when a terminal marker ([DONE], finish_reason, message_stop, done:true) was seen. */
	completed: boolean
}

interface ParsedEvent {
	delta?: StreamDelta
	done?: boolean
	finishReason?: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function pickString(value: unknown): string | undefined {
	return typeof value === 'string' && value.length > 0 ? value : undefined
}

function errorMessageFrom(value: unknown): string {
	if (typeof value === 'string' && value.trim()) return value.trim()
	if (isRecord(value)) {
		if (typeof value.message === 'string' && value.message.trim()) return value.message.trim()
		if (value.error !== undefined) return errorMessageFrom(value.error)
		try {
			return JSON.stringify(value)
		} catch {
			// fall through
		}
	}
	return 'Provider stream error'
}

export function parseStreamData(data: string, apiType: ApiType): ParsedEvent | null {
	const trimmed = data.trim()
	if (!trimmed) return null
	if (trimmed === '[DONE]') return { done: true }

	let json: unknown
	try {
		json = JSON.parse(trimmed)
	} catch {
		throw new StreamParseError('Malformed stream event')
	}
	if (!isRecord(json)) return null

	if (apiType === 'anthropic') {
		const event = json
		if (event.type === 'error') {
			throw new StreamProviderError(errorMessageFrom(event.error))
		}
		if (event.type === 'message_stop') return { done: true }
		if (event.type === 'message_delta' && isRecord(event.delta)) {
			const reason = pickString(event.delta.stop_reason)
			if (reason) return { finishReason: reason }
		}
		if (event.type === 'content_block_delta' && isRecord(event.delta)) {
			const delta = event.delta
			if (delta.type === 'text_delta') {
				const text = pickString(delta.text)
				return text ? { delta: { text } } : null
			}
			if (delta.type === 'thinking_delta') {
				const reasoning = pickString(delta.thinking)
				return reasoning ? { delta: { reasoning } } : null
			}
		}
		if (event.type === 'content_block_start' && isRecord(event.content_block)) {
			const block = event.content_block
			const text = pickString(block.text)
			if (text) return { delta: { text } }
		}
		return null
	}

	if (apiType === 'gemini') {
		const root = json
		if (root.error !== undefined && root.error !== null) {
			throw new StreamProviderError(errorMessageFrom(root.error))
		}
		const candidates = Array.isArray(root.candidates) ? root.candidates : []
		let text = ''
		let reasoning = ''
		let finishReason: string | undefined
		for (const candidate of candidates) {
			if (!isRecord(candidate)) continue
			const content = isRecord(candidate.content) ? candidate.content : undefined
			const parts = Array.isArray(content?.parts) ? (content.parts as unknown[]) : []
			for (const part of parts) {
				if (!isRecord(part)) continue
				const value = pickString(part.text)
				if (!value) continue
				if (part.thought === true) reasoning += value
				else text += value
			}
			const reason = pickString(candidate.finishReason)
			if (reason) finishReason = reason
		}
		const delta: StreamDelta = {}
		if (text) delta.text = text
		if (reasoning) delta.reasoning = reasoning
		if (!delta.text && !delta.reasoning && !finishReason) return null
		return {
			...(delta.text || delta.reasoning ? { delta } : {}),
			...(finishReason ? { finishReason } : {}),
		}
	}

	// OpenAI-compatible (including Ollama's OpenAI endpoint and the OpenAI-style
	// Gemini endpoint) and Ollama's native /api/chat JSON lines.
	const root = json
	if (root.error !== undefined && root.error !== null) {
		throw new StreamProviderError(errorMessageFrom(root.error))
	}
	const choices = Array.isArray(root.choices) ? root.choices : []
	let text = ''
	let reasoning = ''
	let finishReason: string | undefined
	for (const choice of choices) {
		if (!isRecord(choice)) continue
		const delta = (
			isRecord(choice.delta) ? choice.delta : isRecord(choice.message) ? choice.message : undefined
		) as Record<string, unknown> | undefined
		if (delta) {
			text += pickString(delta.content) ?? ''
			reasoning +=
				pickString(delta.reasoning_content) ??
				pickString(delta.reasoning) ??
				pickString(delta.thinking) ??
				''
		}
		const finish = pickString(choice.finish_reason)
		if (finish) finishReason = finish
	}
	if (!text && isRecord(root.message)) {
		const message = root.message
		text += pickString(message.content) ?? ''
		reasoning += pickString(message.thinking) ?? ''
	}
	if (!text && typeof root.response === 'string') text = root.response
	const out: StreamDelta = {}
	if (text) out.text = text
	if (reasoning) out.reasoning = reasoning
	const done = root.done === true || finishReason !== undefined
	const doneReason = root.done === true ? pickString(root.done_reason) : undefined
	const reason = finishReason ?? doneReason
	return {
		...(out.text || out.reasoning ? { delta: out } : {}),
		...(done ? { done: true } : {}),
		...(reason ? { finishReason: reason } : {}),
	}
}

/**
 * Reads an SSE (or Ollama NDJSON) body line by line and reports text/reasoning
 * deltas. A malformed data line or provider error event throws StreamParseError
 * (mapped to BAD_RESPONSE). Early exits cancel the underlying reader.
 */
export async function readStream(
	body: ReadableStream<Uint8Array>,
	apiType: ApiType,
	onDelta: (delta: StreamDelta) => void,
	options?: { shouldStop?: (delta: StreamDelta) => boolean; signal?: AbortSignal },
): Promise<StreamSummary> {
	const reader = body.getReader()
	const decoder = new TextDecoder()
	let buffer = ''
	let finishReason: string | undefined
	let completed = false
	let reachedEof = false
	const signal = options?.signal
	const nextStep = (): Promise<ReadableStreamReadResult<Uint8Array>> => {
		if (!signal) return reader.read()
		if (signal.aborted) {
			return Promise.reject(
				signal.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError'),
			)
		}
		return new Promise((resolve, reject) => {
			const onAbort = () => {
				void reader.cancel().catch(() => {})
				reject(
					signal.reason instanceof Error
						? signal.reason
						: new DOMException('Aborted', 'AbortError'),
				)
			}
			signal.addEventListener('abort', onAbort, { once: true })
			reader.read().then(
				(step) => {
					signal.removeEventListener('abort', onAbort)
					resolve(step)
				},
				(err) => {
					signal.removeEventListener('abort', onAbort)
					reject(err)
				},
			)
		})
	}
	const summary = (): StreamSummary => ({
		finishReason,
		completed: completed || Boolean(finishReason),
	})

	const handleLine = (raw: string): boolean => {
		const line = raw.replace(/\r$/, '').trim()
		if (!line) return false
		let data: string | null = null
		if (line.startsWith('data:')) data = line.slice(5).trim()
		else if (line.startsWith('{')) data = line
		if (data === null || data === '') return false
		const parsed = parseStreamData(data, apiType)
		if (!parsed) return false
		if (parsed.finishReason) finishReason = parsed.finishReason
		if (parsed.delta && (parsed.delta.text || parsed.delta.reasoning)) {
			onDelta(parsed.delta)
			if (options?.shouldStop?.(parsed.delta)) return true
		}
		if (parsed.done) return true
		return false
	}

	try {
		for (;;) {
			const step = await nextStep()
			if (step.done) break
			buffer += decoder.decode(step.value, { stream: true })
			let newline = buffer.indexOf('\n')
			while (newline >= 0) {
				const line = buffer.slice(0, newline)
				buffer = buffer.slice(newline + 1)
				newline = buffer.indexOf('\n')
				if (handleLine(line)) {
					completed = true
					return summary()
				}
			}
		}
		buffer += decoder.decode()
		const tail = buffer.trim()
		if (tail && handleLine(tail)) completed = true
		reachedEof = true
		return summary()
	} finally {
		if (!reachedEof) {
			try {
				await reader.cancel()
			} catch {
				// stream may already be errored or cancelled
			}
		}
		reader.releaseLock()
	}
}
