import type { ApiType, Input, RolePlacement, Sampling } from '../model/types'
import { t } from '../ui/i18n'

export interface MediaPayload {
	mimeType: string
	dataUrl?: string
	videoUrl?: string
}

export type ResolvedPart =
	| { type: 'text'; text: string }
	| { type: 'image'; dataUrl: string; mimeType: string }

export interface PayloadOptions {
	apiType: ApiType
	url: string
	model: string
	apiKey: string
	maxTokens?: number
	systemText: string
	userText: string
	sampling: Sampling
	rolePlacement: RolePlacement
	input: Input
	media?: MediaPayload | null
	/** Multiple images for combined text+image checks; falls back to `media`. */
	medias?: MediaPayload[] | null
	/** Ordered interleaved text/image sequence for multi-modal page selections. */
	parts?: ResolvedPart[] | null
	/** Reference images supplied as context; sent after the main input in the user turn. */
	contextImages?: MediaPayload[] | null
	/** Thinking mode for the request (default: 'off'). 'low' is minimal effort fallback; 'default' sends no thinking flags. */
	thinkingMode?: 'off' | 'low' | 'on' | 'default'
}

export interface BuiltPayload {
	url: string
	init: RequestInit
}

export const CONTEXT_IMAGES_LABEL =
	'ADDITIONAL CONTEXT IMAGES (reference material to consider alongside the context, not the statement itself):'

export function originOf(url: string): string {
	return new URL(url).origin
}

export function headersFor(apiType: ApiType, apiKey: string): Record<string, string> {
	const headers: Record<string, string> = {
		'Content-Type': 'application/json',
		Accept: 'text/event-stream',
	}
	if (apiType === 'anthropic') {
		headers['anthropic-version'] = '2023-06-01'
		headers['anthropic-dangerous-direct-browser-access'] = 'true'
		if (apiKey) headers['x-api-key'] = apiKey
	} else if (apiType === 'gemini') {
		if (apiKey) headers['x-goog-api-key'] = apiKey
	} else if (apiKey) {
		headers.Authorization = 'Bearer ' + apiKey
	}
	return headers
}

export function parseDataUrl(dataUrl: string): { mimeType: string; data: string } {
	const match = /^data:([^;,]+)?(?:;base64)?,(.*)$/s.exec(dataUrl)
	if (!match) return { mimeType: 'application/octet-stream', data: dataUrl }
	return { mimeType: match[1] || 'application/octet-stream', data: match[2] ?? '' }
}

function clampFinite(value: unknown, min: number, max: number): number | undefined {
	if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
	return Math.min(max, Math.max(min, value))
}

/** Clamps enabled sampling params to provider-accepted ranges (Anthropic temperature/top_p 0..1, penalties -2..2). */
export function samplingParams(sampling: Sampling, apiType: ApiType): Record<string, number> {
	const out: Record<string, number> = {}
	const temperature = clampFinite(sampling.temperature.value, 0, apiType === 'anthropic' ? 1 : 2)
	if (sampling.temperature.enabled && temperature !== undefined) out.temperature = temperature
	const topP = clampFinite(sampling.top_p.value, 0, 1)
	if (sampling.top_p.enabled && topP !== undefined) out.top_p = topP
	if (apiType !== 'anthropic') {
		const frequency = clampFinite(sampling.frequency_penalty.value, -2, 2)
		if (sampling.frequency_penalty.enabled && frequency !== undefined)
			out.frequency_penalty = frequency
		const presence = clampFinite(sampling.presence_penalty.value, -2, 2)
		if (sampling.presence_penalty.enabled && presence !== undefined) out.presence_penalty = presence
	}
	return out
}

/** OpenAI o-series and GPT-5 reasoning models reject sampling params and max_tokens. */
export function isOpenAiReasoningModel(model: string): boolean {
	return /^(?:openai\/)?(?:gpt-5|o1|o3|o4)/i.test(model.trim())
}

function isLocalHostname(host: string): boolean {
	return (
		host === 'localhost' ||
		host === '127.0.0.1' ||
		host === '0.0.0.0' ||
		host === '::1' ||
		host === '[::1]' ||
		!host.includes('.') ||
		/^192\.168\./.test(host) ||
		/^10\./.test(host) ||
		/^172\.(1[6-9]|2\d|3[01])\./.test(host)
	)
}

/**
 * Best-effort request fields to turn off thinking/reasoning for a model check.
 * Not every model allows disabling thinking; models that require reasoning get
 * the lowest effort instead (or nothing), and callers may retry without these
 * fields if an endpoint still answers with HTTP 400.
 */
export function thinkingOffParams(
	apiType: ApiType,
	url: string,
	model: string,
): Record<string, unknown> {
	const m = model.toLowerCase()
	let host = ''
	let path = ''
	try {
		const parsed = new URL(url)
		host = parsed.hostname.toLowerCase()
		path = parsed.pathname.toLowerCase()
	} catch {
		// fall back to model-name heuristics only
	}

	if (apiType === 'anthropic') {
		// Models that reject `thinking: { type: 'disabled' }` with 400.
		if (/fable-5|mythos-5|opus-5-5|opus-5-6|sonnet-5-6/.test(m)) {
			return { output_config: { effort: 'low' } }
		}
		if (m.includes('sonnet-5-5')) {
			return { thinking: { type: 'between_tools' }, output_config: { effort: 'low' } }
		}
		if (m.includes('opus-5') || m.includes('haiku-5-5')) {
			return { thinking: { type: 'disabled' }, output_config: { effort: 'low' } }
		}
		return { thinking: { type: 'disabled' } }
	}

	if (apiType === 'gemini') {
		if (m.includes('gemini-3')) return { thinkingConfig: { thinkingLevel: 'low' } }
		// Gemini 2.5 Pro cannot disable thinking (minimum budget is 128).
		if (m.includes('pro')) return {}
		return { thinkingConfig: { thinkingBudget: 0 } }
	}

	// OpenAI-compatible: unknown fields can cause 400 on strict endpoints,
	// therefore only send vendor-specific parameters when matched.
	if (host === 'openrouter.ai' || host.endsWith('.openrouter.ai')) {
		return { reasoning: { enabled: false } }
	}
	if (
		host.endsWith('deepseek.com') ||
		host.endsWith('moonshot.ai') ||
		host.endsWith('moonshot.cn') ||
		host.endsWith('kimi.com')
	) {
		return { thinking: { type: 'disabled' } }
	}
	if (path.endsWith('/api/chat')) {
		// Ollama native API
		return { think: false }
	}
	if (host.endsWith('aliyuncs.com')) {
		return { enable_thinking: false }
	}
	if (m.includes('qwen')) {
		return { enable_thinking: false, chat_template_kwargs: { enable_thinking: false } }
	}
	if (host === 'generativelanguage.googleapis.com') {
		if (m.includes('gemini-2.5') && !m.includes('pro')) return { reasoning_effort: 'none' }
		if (m.includes('gemini-3') || m.includes('pro')) return { reasoning_effort: 'low' }
		return {}
	}
	if (host === 'api.openai.com' && /^(gpt-5|o1|o3|o4)/.test(m)) {
		return { reasoning_effort: 'low' }
	}
	if (isLocalHostname(host)) {
		// Local servers (vLLM, LM Studio, llama.cpp) generally ignore extra fields.
		return { enable_thinking: false, chat_template_kwargs: { enable_thinking: false } }
	}
	return {}
}

/**
 * Request fields for an explicitly enabled thinking mode (popup toggle).
 * Providers whose models already think by default get `{}` so no redundant or
 * unsupported flags are sent. Callers may retry with `'default'` on HTTP 400.
 */
export function thinkingOnParams(
	apiType: ApiType,
	url: string,
	model: string,
	maxTokens?: number,
): Record<string, unknown> {
	const m = model.toLowerCase()
	let host = ''
	let path = ''
	try {
		const parsed = new URL(url)
		host = parsed.hostname.toLowerCase()
		path = parsed.pathname.toLowerCase()
	} catch {
		// fall back to model-name heuristics only
	}

	if (apiType === 'anthropic') {
		// Adaptive thinking is already on by default on these models.
		if (/fable-5|mythos-5|opus-5-5|opus-5-6|sonnet-5-6|sonnet-5-5/.test(m)) return {}
		if (/opus-5|haiku-5-5|sonnet-5|opus-4-[678]|sonnet-4-6/.test(m)) {
			return { thinking: { type: 'adaptive' } }
		}
		// Older thinking models (Claude 3.7, Sonnet 4.5, Haiku 4.5) require budget_tokens < max_tokens.
		const limit = maxTokens && maxTokens > 0 ? maxTokens : 4096
		const budget = Math.max(1024, Math.min(8192, Math.floor(limit / 2)))
		if (budget < limit) return { thinking: { type: 'enabled', budget_tokens: budget } }
		return {}
	}

	if (apiType === 'gemini') {
		if (m.includes('gemini-3')) return {}
		// -1 enables dynamic thinking (2.5 Flash and 2.5 Pro).
		return { thinkingConfig: { thinkingBudget: -1 } }
	}

	if (host === 'openrouter.ai' || host.endsWith('.openrouter.ai')) {
		return { reasoning: { enabled: true } }
	}
	if (path.endsWith('/api/chat')) return { think: true }
	if (host.endsWith('aliyuncs.com')) return { enable_thinking: true }
	if (
		host.endsWith('deepseek.com') ||
		host.endsWith('moonshot.ai') ||
		host.endsWith('moonshot.cn') ||
		host.endsWith('kimi.com')
	) {
		return { thinking: { type: 'enabled' } }
	}
	if (m.includes('qwen')) {
		return { enable_thinking: true, chat_template_kwargs: { enable_thinking: true } }
	}
	return {}
}

export function buildPayload(options: PayloadOptions): BuiltPayload {
	const { apiType, url, model, apiKey, sampling, systemText, userText, input, media } = options
	const headers = headersFor(apiType, apiKey)
	const ordered =
		input.kind === 'image' && options.parts?.length
			? options.parts.filter((p) => p.type !== 'text' || Boolean(p.text))
			: null
	const hasOrdered = Boolean(ordered && ordered.length > 0)
	const images = (
		!hasOrdered && input.kind === 'image' ? (options.medias ?? (media ? [media] : [])) : []
	).filter((m): m is MediaPayload & { dataUrl: string } => Boolean(m?.dataUrl))
	const imageText = userText.trim()
		? userText
		: images.length > 0 || hasOrdered
			? t('prompt.checkImage')
			: userText
	const ctxImages = (options.contextImages ?? []).filter(
		(m): m is MediaPayload & { dataUrl: string } => Boolean(m?.dataUrl),
	)

	if (apiType === 'anthropic') {
		const content: unknown[] = []
		if (hasOrdered) {
			for (const part of ordered!) {
				if (part.type === 'text') {
					content.push({ type: 'text', text: part.text })
				} else {
					const parsed = parseDataUrl(part.dataUrl)
					content.push({
						type: 'image',
						source: {
							type: 'base64',
							media_type: part.mimeType || parsed.mimeType,
							data: parsed.data,
						},
					})
				}
			}
		} else {
			for (const img of images) {
				const parsed = parseDataUrl(img.dataUrl)
				content.push({
					type: 'image',
					source: {
						type: 'base64',
						media_type: img.mimeType || parsed.mimeType,
						data: parsed.data,
					},
				})
			}
			if (images.length > 0 || userText.trim() || ctxImages.length === 0) {
				content.push({ type: 'text', text: images.length > 0 ? imageText : userText })
			}
		}
		if (ctxImages.length > 0) {
			if (content.length === 0 && userText.trim()) content.push({ type: 'text', text: userText })
			content.push({ type: 'text', text: CONTEXT_IMAGES_LABEL })
			for (const img of ctxImages) {
				const parsed = parseDataUrl(img.dataUrl)
				content.push({
					type: 'image',
					source: {
						type: 'base64',
						media_type: img.mimeType || parsed.mimeType,
						data: parsed.data,
					},
				})
			}
		}
		const body: Record<string, unknown> = {
			model,
			max_tokens: options.maxTokens && options.maxTokens > 0 ? options.maxTokens : 4096,
			messages: [{ role: 'user', content }],
			stream: true,
		}
		if (options.rolePlacement === 'system' && systemText) body.system = systemText
		const thinkingMode = options.thinkingMode ?? 'off'
		if (thinkingMode === 'off' || thinkingMode === 'low')
			Object.assign(body, thinkingOffParams('anthropic', url, model))
		else if (thinkingMode === 'on')
			Object.assign(body, thinkingOnParams('anthropic', url, model, body.max_tokens as number))
		// Non-default temperature/top_p are rejected on Claude when thinking is enabled.
		if (thinkingMode !== 'on') Object.assign(body, samplingParams(sampling, 'anthropic'))
		return {
			url,
			init: {
				method: 'POST',
				headers,
				body: JSON.stringify(body),
				redirect: 'error',
				credentials: 'omit',
				cache: 'no-store',
			},
		}
	}

	if (apiType === 'gemini') {
		const origin = originOf(url)
		const parts: unknown[] = []
		if (hasOrdered) {
			for (const part of ordered!) {
				if (part.type === 'text') parts.push({ text: part.text })
				else {
					const parsed = parseDataUrl(part.dataUrl)
					parts.push({
						inlineData: { mimeType: part.mimeType || parsed.mimeType, data: parsed.data },
					})
				}
			}
		} else {
			parts.push({ text: images.length > 0 ? imageText : userText })
			for (const img of images) {
				const parsed = parseDataUrl(img.dataUrl)
				parts.push({ inlineData: { mimeType: img.mimeType || parsed.mimeType, data: parsed.data } })
			}
		}
		if (input.kind === 'video') {
			if (input.videoKind === 'youtube' && input.videoUrl) {
				parts.push({ fileData: { fileUri: input.videoUrl, mimeType: 'video/*' } })
			} else if (media?.dataUrl) {
				const parsed = parseDataUrl(media.dataUrl)
				parts.push({
					inlineData: { mimeType: media.mimeType || parsed.mimeType, data: parsed.data },
				})
			}
		}
		if (ctxImages.length > 0) {
			parts.push({ text: CONTEXT_IMAGES_LABEL })
			for (const img of ctxImages) {
				const parsed = parseDataUrl(img.dataUrl)
				parts.push({
					inlineData: { mimeType: img.mimeType || parsed.mimeType, data: parsed.data },
				})
			}
		}
		const generationConfig: Record<string, unknown> = {}
		const geminiSampling = samplingParams(sampling, 'gemini')
		if (geminiSampling.temperature !== undefined)
			generationConfig.temperature = geminiSampling.temperature
		if (geminiSampling.top_p !== undefined) generationConfig.topP = geminiSampling.top_p
		if (geminiSampling.frequency_penalty !== undefined)
			generationConfig.frequencyPenalty = geminiSampling.frequency_penalty
		if (geminiSampling.presence_penalty !== undefined)
			generationConfig.presencePenalty = geminiSampling.presence_penalty
		if (options.maxTokens && options.maxTokens > 0)
			generationConfig.maxOutputTokens = options.maxTokens
		if (options.thinkingMode !== 'default') {
			Object.assign(
				generationConfig,
				options.thinkingMode === 'on'
					? thinkingOnParams('gemini', url, model)
					: thinkingOffParams('gemini', url, model),
			)
		}
		const body: Record<string, unknown> = {
			contents: [{ role: 'user', parts }],
			generationConfig,
		}
		if (options.rolePlacement === 'system' && systemText) {
			body.systemInstruction = { parts: [{ text: systemText }] }
		}
		return {
			url:
				origin + '/v1beta/models/' + encodeURIComponent(model) + ':streamGenerateContent?alt=sse',
			init: {
				method: 'POST',
				headers,
				body: JSON.stringify(body),
				redirect: 'error',
				credentials: 'omit',
				cache: 'no-store',
			},
		}
	}

	// OpenAI-compatible (also Ollama's OpenAI endpoint and the OpenAI-style Gemini template)
	const contentParts: unknown[] = []
	if (hasOrdered) {
		for (const part of ordered!) {
			if (part.type === 'text') contentParts.push({ type: 'text', text: part.text })
			else contentParts.push({ type: 'image_url', image_url: { url: part.dataUrl } })
		}
	} else {
		for (const img of images) {
			contentParts.push({ type: 'image_url', image_url: { url: img.dataUrl } })
		}
		if (contentParts.length > 0) contentParts.unshift({ type: 'text', text: imageText })
	}
	if (ctxImages.length > 0) {
		if (contentParts.length === 0 && userText.trim()) {
			contentParts.push({ type: 'text', text: userText })
		}
		contentParts.push({ type: 'text', text: CONTEXT_IMAGES_LABEL })
		for (const img of ctxImages) {
			contentParts.push({ type: 'image_url', image_url: { url: img.dataUrl } })
		}
	}
	const messages: unknown[] = []
	if (options.rolePlacement === 'system' && systemText)
		messages.push({ role: 'system', content: systemText })
	messages.push({ role: 'user', content: contentParts.length > 0 ? contentParts : userText })
	const body: Record<string, unknown> = { model }
	const thinkingMode = options.thinkingMode ?? 'off'
	if (thinkingMode !== 'default') {
		Object.assign(
			body,
			thinkingMode === 'on'
				? thinkingOnParams('openai', url, model, options.maxTokens)
				: thinkingMode === 'low' &&
					  (new URL(url).hostname.toLowerCase() === 'openrouter.ai' ||
							new URL(url).hostname.toLowerCase().endsWith('.openrouter.ai'))
					? { reasoning: { effort: 'low' } }
					: thinkingOffParams('openai', url, model),
		)
	}
	body.messages = messages
	body.stream = true
	// OpenAI reasoning models (and requests sending reasoning_effort) reject sampling parameters.
	const reasoningModel = isOpenAiReasoningModel(model)
	const skipSampling =
		reasoningModel ||
		body.reasoning_effort !== undefined ||
		(thinkingMode === 'on' && originOf(url) === 'https://api.openai.com')
	if (!skipSampling) Object.assign(body, samplingParams(sampling, 'openai'))
	if (options.maxTokens && options.maxTokens > 0) {
		if (reasoningModel) body.max_completion_tokens = options.maxTokens
		else body.max_tokens = options.maxTokens
	}
	return {
		url,
		init: {
			method: 'POST',
			headers,
			body: JSON.stringify(body),
			redirect: 'error',
			credentials: 'omit',
			cache: 'no-store',
		},
	}
}

/** Two-pass fallback: keep the prompt and user text apart for inline placement. */
export function inlineUserText(
	systemText: string,
	userText: string,
	placement: RolePlacement,
): string {
	if (placement !== 'inline') return userText
	return systemText + '\n\n' + userText
}
