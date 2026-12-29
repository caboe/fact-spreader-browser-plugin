import type { ApiType, ApiError, Endpoint } from '../../model/types'
import { buildPayload, headersFor } from '../payload'
import { defaultSampling } from '../../model/schema'
import { readStream } from '../stream'

export const DIRECTORY_TIMEOUT_MS = 15_000
export const TEST_ENDPOINT_TIMEOUT_MS = 15_000

export type ModelDirectoryResult = { ok: true; models: string[]; fetchedAt: number } | ApiError

export function modelsUrlFor(endpoint: Pick<Endpoint, 'url' | 'apiType' | 'modelsUrl'>): string {
	if (endpoint.modelsUrl && endpoint.modelsUrl.trim()) return endpoint.modelsUrl.trim()
	let url: URL
	try {
		url = new URL(endpoint.url)
	} catch {
		return ''
	}
	if (endpoint.apiType === 'anthropic') return url.origin + '/v1/models'
	if (endpoint.apiType === 'gemini') return url.origin + '/v1beta/models'
	const path = url.pathname.replace(/\/+$/, '')
	if (path.endsWith('/api/chat')) return url.origin + '/api/tags'
	if (path.endsWith('/chat/completions')) {
		return url.origin + path.slice(0, -'/chat/completions'.length) + '/models'
	}
	if (path.endsWith('/models')) return url.href
	return url.origin + '/v1/models'
}

export function sameOrigin(a: string, b: string): boolean {
	try {
		return new URL(a).origin === new URL(b).origin
	} catch {
		return false
	}
}

export function parseModelIds(apiType: ApiType, data: unknown): string[] {
	if (typeof data !== 'object' || data === null) return []
	const root = data as Record<string, unknown>
	if (Array.isArray(root.models)) {
		// Ollama (/api/tags) and Gemini (/v1beta/models)
		const ids: string[] = []
		for (const entry of root.models) {
			const model = entry as Record<string, unknown>
			const name = typeof model.name === 'string' ? model.name : ''
			if (!name) continue
			if (apiType === 'gemini') {
				const methods = Array.isArray(model.supportedGenerationMethods)
					? model.supportedGenerationMethods
					: []
				if (!methods.includes('generateContent')) continue
				ids.push(name.replace(/^models\//, ''))
			} else {
				ids.push(name)
			}
		}
		return ids
	}
	if (Array.isArray(root.data)) {
		return root.data
			.map((entry) => (entry as Record<string, unknown>)?.id)
			.filter((id): id is string => typeof id === 'string' && id.length > 0)
	}
	return []
}

function statusError(status: number): ApiError {
	if (status === 401 || status === 403) return { ok: false, code: 'AUTH_FAILED' }
	if (status === 429) return { ok: false, code: 'RATE_LIMITED' }
	return { ok: false, code: 'BAD_RESPONSE' }
}

export async function fetchModelList(
	endpoint: Pick<Endpoint, 'url' | 'apiType' | 'apiKey' | 'modelsUrl'>,
	fetchImpl: typeof fetch = (...args) => fetch(...args),
	options: { timeoutMs?: number } = {},
): Promise<ModelDirectoryResult> {
	const modelsUrl = modelsUrlFor(endpoint)
	if (!urlIsValid(modelsUrl)) return { ok: false, code: 'BAD_RESPONSE' }
	if (!sameOrigin(endpoint.url, modelsUrl)) return { ok: false, code: 'ORIGIN_MISMATCH' }
	const headers: Record<string, string> = {
		...headersFor(endpoint.apiType, endpoint.apiKey),
		Accept: 'application/json',
	}
	let response: Response
	try {
		response = await fetchImpl(modelsUrl, {
			method: 'GET',
			headers,
			redirect: 'error',
			credentials: 'omit',
			cache: 'no-store',
			signal: AbortSignal.timeout(options.timeoutMs ?? DIRECTORY_TIMEOUT_MS),
		})
	} catch {
		return { ok: false, code: 'NETWORK' }
	}
	if (!response.ok) return statusError(response.status)
	let data: unknown
	try {
		data = await response.json()
	} catch {
		return { ok: false, code: 'BAD_RESPONSE' }
	}
	const models = parseModelIds(endpoint.apiType, data)
	if (models.length === 0) return { ok: false, code: 'EMPTY_LIST' }
	return { ok: true, models, fetchedAt: Date.now() }
}

function urlIsValid(url: string): boolean {
	try {
		const parsed = new URL(url)
		return parsed.protocol === 'http:' || parsed.protocol === 'https:'
	} catch {
		return false
	}
}

export interface TestEndpointResult {
	ok: true
	model: string
	latencyMs: number
}

/** Sends a tiny real request, resolves ok only after a non-empty text or reasoning delta. */
export async function testEndpoint(
	draft: Pick<Endpoint, 'url' | 'model' | 'apiKey' | 'apiType' | 'maxTokens' | 'rolePlacement'>,
	fetchImpl: typeof fetch = (...args) => fetch(...args),
	options: { timeoutMs?: number } = {},
): Promise<TestEndpointResult | ApiError> {
	const startedAt = Date.now()
	const endpointOptions = {
		apiType: draft.apiType,
		url: draft.url,
		model: draft.model,
		apiKey: draft.apiKey,
		maxTokens: 16,
		systemText: '',
		userText: 'Sag kurz Hallo und nenne keine weiteren Details.',
		sampling: defaultSampling(),
		rolePlacement: 'system' as const,
		input: {
			kind: 'text' as const,
			text: 'Sag kurz Hallo und nenne keine weiteren Details.',
			source: 'typed' as const,
			edited: false,
		},
		media: null,
	}
	const controller = new AbortController()
	let timedOut = false
	const timer = setTimeout(() => {
		timedOut = true
		controller.abort()
	}, options.timeoutMs ?? TEST_ENDPOINT_TIMEOUT_MS)
	try {
		let payload = buildPayload(endpointOptions)
		let response: Response
		try {
			response = await fetchImpl(payload.url, { ...payload.init, signal: controller.signal })
			if (response.status === 400) {
				const fallback = buildPayload({ ...endpointOptions, thinkingMode: 'default' })
				if (fallback.init.body !== payload.init.body) {
					payload = fallback
					response = await fetchImpl(payload.url, { ...payload.init, signal: controller.signal })
				}
			}
		} catch {
			return { ok: false, code: 'NETWORK' }
		}
		if (!response.ok) return statusError(response.status)
		if (!response.body) return { ok: false, code: 'BAD_RESPONSE' }
		if (response.headers?.get?.('content-type')?.toLowerCase().includes('text/html')) {
			return { ok: false, code: 'BAD_RESPONSE' }
		}
		let gotText = false
		try {
			await readStream(
				response.body,
				draft.apiType,
				(delta) => {
					if (delta.text?.trim() || delta.reasoning?.trim()) gotText = true
				},
				{ shouldStop: () => gotText, signal: controller.signal },
			)
		} catch (error) {
			if (timedOut) return { ok: false, code: 'NETWORK' }
			if (controller.signal.aborted) return { ok: false, code: 'NETWORK' }
			return {
				ok: false,
				code: 'BAD_RESPONSE',
				detail: error instanceof Error ? error.message : undefined,
			}
		}
		if (timedOut || !gotText) return { ok: false, code: 'BAD_RESPONSE' }
		return { ok: true, model: draft.model, latencyMs: Date.now() - startedAt }
	} finally {
		clearTimeout(timer)
		if (!controller.signal.aborted) controller.abort()
	}
}

export function findEndpointDraft(value: unknown): Partial<Endpoint> | null {
	if (typeof value !== 'object' || value === null) return null
	const candidate = value as Record<string, unknown>
	if (typeof candidate.url !== 'string' || !candidate.url) return null
	if (
		candidate.apiType !== 'openai' &&
		candidate.apiType !== 'anthropic' &&
		candidate.apiType !== 'gemini'
	)
		return null
	return candidate as Partial<Endpoint>
}
