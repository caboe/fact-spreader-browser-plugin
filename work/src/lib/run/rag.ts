import type { ApiError, RagEndpoint, RagMode } from '../model/types'
import { isRecord } from '../model/schema'

export const RAG_TIMEOUT_MS = 15_000
export const RAG_TEST_TIMEOUT_MS = 30_000

export const RAG_MODES: RagMode[] = ['local', 'global', 'hybrid', 'naive', 'mix']

export type RagRequestDraft = Pick<RagEndpoint, 'url' | 'apiKey' | 'mode' | 'top_k'>

export function findRagDraft(value: unknown): RagRequestDraft | null {
	if (!isRecord(value)) return null
	if (typeof value.url !== 'string' || !value.url.trim()) return null
	const mode = RAG_MODES.includes(value.mode as RagMode) ? (value.mode as RagMode) : 'hybrid'
	const rawTopK = typeof value.top_k === 'number' && Number.isFinite(value.top_k) ? value.top_k : 5
	return {
		url: value.url.trim(),
		apiKey: typeof value.apiKey === 'string' ? value.apiKey.trim() : '',
		mode,
		top_k: Math.min(50, Math.max(1, Math.round(rawTopK))),
	}
}

/** Uniform LightRAG query request: POST { query, mode, top_k } with optional X-API-Key. */
export function ragRequestInit(
	draft: RagRequestDraft,
	query: string,
	signal: AbortSignal,
): RequestInit {
	const headers: Record<string, string> = { 'Content-Type': 'application/json' }
	if (draft.apiKey.trim()) headers['X-API-Key'] = draft.apiKey.trim()
	return {
		method: 'POST',
		headers,
		body: JSON.stringify({ query, mode: draft.mode, top_k: draft.top_k }),
		redirect: 'error',
		credentials: 'omit',
		cache: 'no-store',
		signal,
	}
}

function extractPassagesText(documents: unknown[]): string {
	const sections: string[] = []
	for (const item of documents) {
		if (!isRecord(item) || !Array.isArray(item.chunks)) continue
		const chunks = item.chunks
			.map((chunk) =>
				isRecord(chunk) && typeof chunk.content === 'string' ? chunk.content.trim() : '',
			)
			.filter((content) => content.length > 0)
		if (chunks.length === 0) continue
		const doc = isRecord(item.document) ? item.document : {}
		const meta: string[] = []
		if (typeof doc.title === 'string' && doc.title.trim()) meta.push(doc.title.trim())
		if (typeof doc.publisher === 'string' && doc.publisher.trim()) meta.push(doc.publisher.trim())
		if (typeof doc.url === 'string' && doc.url.trim()) meta.push(doc.url.trim())
		sections.push((meta.length > 0 ? '[' + meta.join(' | ') + ']\n' : '') + chunks.join('\n'))
	}
	return sections.join('\n\n').slice(0, 20000)
}

export function extractRagText(data: unknown): string {
	if (typeof data === 'string') return data
	if (!isRecord(data)) return ''
	const strings: string[] = []
	const visit = (value: unknown): void => {
		if (typeof value === 'string') {
			strings.push(value)
			return
		}
		if (Array.isArray(value)) {
			value.forEach(visit)
			return
		}
		if (isRecord(value)) Object.values(value).forEach(visit)
	}
	for (const key of ['response', 'context', 'answer', 'result', 'data', 'contexts']) {
		if (data[key] !== undefined) visit(data[key])
	}
	if (strings.some((s) => s.trim())) return strings.join('\n').slice(0, 20000)
	if (Array.isArray(data.documents)) return extractPassagesText(data.documents)
	if (strings.length === 0) visit(data)
	return strings.join('\n').slice(0, 20000)
}

export interface TestRagResult {
	ok: true
	latencyMs: number
	chars: number
	preview: string
}

function problemDetail(raw: string): string {
	try {
		const parsed: unknown = JSON.parse(raw)
		if (isRecord(parsed)) {
			if (typeof parsed.detail === 'string' && parsed.detail.trim()) return parsed.detail.trim()
			if (typeof parsed.title === 'string' && parsed.title.trim()) return parsed.title.trim()
			if (typeof parsed.message === 'string' && parsed.message.trim()) return parsed.message.trim()
		}
	} catch {
		// not JSON
	}
	return raw.replace(/\s+/g, ' ').trim().slice(0, 200)
}

/** Sends a small real query to the RAG endpoint so reachability, auth and response shape are checked. */
export async function testRagEndpoint(
	draft: RagRequestDraft,
	fetchImpl: typeof fetch = (...args) => fetch(...args),
	options: { timeoutMs?: number; query?: string } = {},
): Promise<TestRagResult | ApiError> {
	let parsed: URL
	try {
		parsed = new URL(draft.url.trim())
	} catch {
		return { ok: false, code: 'BAD_RESPONSE', detail: 'Invalid URL' }
	}
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
		return { ok: false, code: 'BAD_RESPONSE', detail: 'URL must use http:// or https://' }
	}
	const startedAt = Date.now()
	const timeoutMs = options.timeoutMs ?? RAG_TEST_TIMEOUT_MS
	const signal = AbortSignal.timeout(timeoutMs)
	let response: Response
	try {
		response = await fetchImpl(
			draft.url.trim(),
			ragRequestInit(draft, options.query ?? 'test query', signal),
		)
	} catch (error) {
		const detail = signal.aborted
			? `Timeout after ${timeoutMs} ms`
			: error instanceof Error
				? error.message
				: String(error)
		return { ok: false, code: 'NETWORK', detail }
	}
	const contentType = response.headers?.get?.('content-type')?.toLowerCase() ?? ''
	if (!response.ok) {
		let extra = ''
		if (!contentType.includes('text/html')) {
			try {
				const parsedDetail = problemDetail(await response.text())
				if (parsedDetail) extra = ' – ' + parsedDetail
			} catch {
				// body unavailable
			}
		}
		const detail =
			'HTTP ' + response.status + (response.statusText ? ' ' + response.statusText : '') + extra
		if (response.status === 401 || response.status === 403) {
			return { ok: false, code: 'AUTH_FAILED', detail }
		}
		if (response.status === 429) return { ok: false, code: 'RATE_LIMITED', detail }
		return { ok: false, code: 'HTTP_ERROR', detail }
	}
	let raw: string
	try {
		raw = await response.text()
	} catch (error) {
		return {
			ok: false,
			code: 'BAD_RESPONSE',
			detail: error instanceof Error ? error.message : String(error),
		}
	}
	if (contentType.includes('text/html') || /^\s*<!doctype html/i.test(raw)) {
		return {
			ok: false,
			code: 'BAD_RESPONSE',
			detail: 'Server returned HTML instead of RAG context (check the URL, e.g. …/query).',
		}
	}
	let text = ''
	try {
		text = extractRagText(JSON.parse(raw))
	} catch {
		text = extractRagText(raw).slice(0, 20000)
	}
	const compact = text.replace(/\s+/g, ' ').trim()
	return {
		ok: true,
		latencyMs: Date.now() - startedAt,
		chars: text.trim().length,
		preview: compact.slice(0, 240),
	}
}
