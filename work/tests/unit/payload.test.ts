import { describe, expect, it } from 'vitest'
import {
	buildPayload,
	CONTEXT_IMAGES_LABEL,
	headersFor,
	parseDataUrl,
	samplingParams,
} from '../../src/lib/run/payload'
import { defaultSampling } from '../../src/lib/model/schema'

const input = { kind: 'text' as const, text: 'Aussage', source: 'typed' as const, edited: false }

function base(apiType: 'openai' | 'anthropic' | 'gemini') {
	return {
		apiType,
		url:
			apiType === 'anthropic'
				? 'https://api.anthropic.com/v1/messages'
				: apiType === 'gemini'
					? 'https://generativelanguage.googleapis.com/v1beta/models/x:streamGenerateContent'
					: 'https://api.openai.com/v1/chat/completions',
		model: 'm',
		apiKey: 'k',
		systemText: 'System',
		userText: 'Aussage',
		sampling: defaultSampling(),
		rolePlacement: 'system' as const,
		input,
		media: null,
	}
}

describe('payload', () => {
	it('sets api type specific headers', () => {
		expect(headersFor('openai', 'k').Authorization).toBe('Bearer k')
		expect(headersFor('anthropic', 'k')['x-api-key']).toBe('k')
		expect(headersFor('anthropic', 'k')['anthropic-version']).toBe('2023-06-01')
		expect(headersFor('gemini', 'k')['x-goog-api-key']).toBe('k')
		expect(headersFor('openai', '').Authorization).toBeUndefined()
	})

	it('applies sampling only when enabled and no penalties for Anthropic', () => {
		const sampling = defaultSampling()
		sampling.top_p.enabled = false
		expect(samplingParams(sampling, 'openai')).toHaveProperty('temperature')
		expect(samplingParams(sampling, 'openai')).not.toHaveProperty('top_p')
		expect(samplingParams(sampling, 'anthropic')).not.toHaveProperty('frequency_penalty')
		expect(samplingParams(sampling, 'anthropic')).not.toHaveProperty('presence_penalty')
	})

	it('only sends max_tokens when set for OpenAI, default 4096 for Anthropic', () => {
		const openai = buildPayload(base('openai'))
		expect(JSON.parse(String(openai.init.body))).not.toHaveProperty('max_tokens')
		const openai2 = buildPayload({ ...base('openai'), maxTokens: 16 })
		expect(JSON.parse(String(openai2.init.body)).max_tokens).toBe(16)
		const anthropic = buildPayload(base('anthropic'))
		expect(JSON.parse(String(anthropic.init.body)).max_tokens).toBe(4096)
	})

	it('builds the native Gemini streaming request', () => {
		const p = buildPayload({ ...base('gemini'), maxTokens: 16 })
		expect(p.url).toContain('/v1beta/models/m:streamGenerateContent?alt=sse')
		const body = JSON.parse(String(p.init.body))
		expect(body.systemInstruction.parts[0].text).toBe('System')
		expect(body.generationConfig.maxOutputTokens).toBe(16)
		expect(body.generationConfig).toHaveProperty('frequencyPenalty')
	})

	it('uses fetch security options for every apiType', () => {
		for (const apiType of ['openai', 'anthropic', 'gemini'] as const) {
			const p = buildPayload(base(apiType))
			expect(p.init.redirect).toBe('error')
			expect(p.init.credentials).toBe('omit')
			expect(p.init.cache).toBe('no-store')
		}
	})

	it('parses data urls and embeds images per api type', () => {
		expect(parseDataUrl('data:image/png;base64,AAAA')).toEqual({
			mimeType: 'image/png',
			data: 'AAAA',
		})
		const opts = {
			...base('openai'),
			input: { ...input, kind: 'image' as const },
			media: { mimeType: 'image/png', dataUrl: 'data:image/png;base64,AAAA' },
		}
		const body = JSON.parse(String(buildPayload(opts).init.body))
		expect(body.messages[1].content[1].type).toBe('image_url')
		const anthropic = JSON.parse(String(buildPayload({ ...opts, apiType: 'anthropic' }).init.body))
		expect(anthropic.messages[0].content[0].type).toBe('image')
		const gemini = JSON.parse(String(buildPayload({ ...opts, apiType: 'gemini' }).init.body))
		expect(gemini.contents[0].parts[1].inlineData.data).toBe('AAAA')
	})

	it('embeds multiple images with text and omits images when none are passed', () => {
		const opts = {
			...base('openai'),
			input: { ...input, kind: 'image' as const },
			medias: [
				{ mimeType: 'image/png', dataUrl: 'data:image/png;base64,AAAA' },
				{ mimeType: 'image/png', dataUrl: 'data:image/png;base64,BBBB' },
			],
		}
		const openai = JSON.parse(String(buildPayload(opts).init.body))
		expect(openai.messages[1].content.map((p: { type: string }) => p.type)).toEqual([
			'text',
			'image_url',
			'image_url',
		])
		expect(openai.messages[1].content[0].text).toBe('Aussage')

		const anthropic = JSON.parse(String(buildPayload({ ...opts, apiType: 'anthropic' }).init.body))
		expect(anthropic.messages[0].content.map((p: { type: string }) => p.type)).toEqual([
			'image',
			'image',
			'text',
		])
		expect(anthropic.messages[0].content[0].source.data).toBe('AAAA')
		expect(anthropic.messages[0].content[1].source.data).toBe('BBBB')

		const gemini = JSON.parse(String(buildPayload({ ...opts, apiType: 'gemini' }).init.body))
		expect(gemini.contents[0].parts).toHaveLength(3)
		expect(gemini.contents[0].parts[2].inlineData.data).toBe('BBBB')

		const textOnly = JSON.parse(
			String(buildPayload({ ...opts, input: { ...input, kind: 'text' as const } }).init.body),
		)
		expect(textOnly.messages[1].content).toBe('Aussage')
	})

	it('keeps the given order when interleaved parts are provided', () => {
		const parts = [
			{ type: 'text' as const, text: 'Behauptung 1' },
			{ type: 'image' as const, dataUrl: 'data:image/jpeg;base64,AAA1', mimeType: 'image/jpeg' },
			{ type: 'text' as const, text: 'Behauptung 2' },
			{ type: 'image' as const, dataUrl: 'data:image/jpeg;base64,AAA2', mimeType: 'image/jpeg' },
		]
		const opts = {
			...base('openai'),
			input: { ...input, kind: 'image' as const },
			parts,
		}
		const openai = JSON.parse(String(buildPayload(opts).init.body))
		expect(openai.messages[1].content.map((p: { type: string }) => p.type)).toEqual([
			'text',
			'image_url',
			'text',
			'image_url',
		])
		expect(openai.messages[1].content[1].image_url.url).toBe('data:image/jpeg;base64,AAA1')

		const anthropic = JSON.parse(String(buildPayload({ ...opts, apiType: 'anthropic' }).init.body))
		expect(anthropic.messages[0].content.map((p: { type: string }) => p.type)).toEqual([
			'text',
			'image',
			'text',
			'image',
		])
		expect(anthropic.messages[0].content[3].source.data).toBe('AAA2')

		const gemini = JSON.parse(String(buildPayload({ ...opts, apiType: 'gemini' }).init.body))
		expect(
			gemini.contents[0].parts.map((p: Record<string, unknown>) =>
				'text' in p ? 'text' : 'image',
			),
		).toEqual(['text', 'image', 'text', 'image'])
		expect(gemini.contents[0].parts[3].inlineData.data).toBe('AAA2')
	})

	it('disables thinking per provider where supported', () => {
		const body = (opts: Partial<Parameters<typeof buildPayload>[0]>) =>
			JSON.parse(String(buildPayload({ ...base('openai'), ...opts }).init.body))

		const or = body({
			url: 'https://openrouter.ai/api/v1/chat/completions',
			model: 'qwen/qwen3-32b',
		})
		expect(or.reasoning).toEqual({ enabled: false })

		const ds = body({ url: 'https://api.deepseek.com/chat/completions', model: 'deepseek-chat' })
		expect(ds.thinking).toEqual({ type: 'disabled' })

		const qwen = body({
			url: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions',
			model: 'qwen-plus',
		})
		expect(qwen.enable_thinking).toBe(false)

		const ollama = body({ url: 'http://localhost:11434/api/chat', model: 'qwen3' })
		expect(ollama.think).toBe(false)

		const geminiShim = body({
			url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
			model: 'gemini-2.5-flash',
		})
		expect(geminiShim.reasoning_effort).toBe('none')

		// Strict unknown endpoint: no extra fields
		const strict = body({
			url: 'https://api.mistral.ai/v1/chat/completions',
			model: 'mistral-large-latest',
		})
		expect(strict).not.toHaveProperty('reasoning')
		expect(strict).not.toHaveProperty('enable_thinking')
		expect(strict).not.toHaveProperty('thinking')

		// thinkingMode: 'default' leaves everything untouched
		const off = body({
			url: 'https://openrouter.ai/api/v1/chat/completions',
			thinkingMode: 'default',
		})
		expect(off).not.toHaveProperty('reasoning')

		const anthropic = JSON.parse(
			String(buildPayload({ ...base('anthropic'), model: 'claude-sonnet-4-6' }).init.body),
		)
		expect(anthropic.thinking).toEqual({ type: 'disabled' })
		const adaptiveClaude = JSON.parse(
			String(buildPayload({ ...base('anthropic'), model: 'claude-opus-5-6' }).init.body),
		)
		expect(adaptiveClaude).not.toHaveProperty('thinking')
		expect(adaptiveClaude.output_config).toEqual({ effort: 'low' })

		const geminiFlash = JSON.parse(
			String(buildPayload({ ...base('gemini'), model: 'gemini-2.5-flash' }).init.body),
		)
		expect(geminiFlash.generationConfig.thinkingConfig).toEqual({ thinkingBudget: 0 })
		const geminiPro = JSON.parse(
			String(buildPayload({ ...base('gemini'), model: 'gemini-2.5-pro' }).init.body),
		)
		expect(geminiPro.generationConfig).not.toHaveProperty('thinkingConfig')
		const gemini3 = JSON.parse(
			String(buildPayload({ ...base('gemini'), model: 'gemini-3-flash' }).init.body),
		)
		expect(gemini3.generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'low' })
	})

	it('enables thinking per provider when thinkingMode is on', () => {
		const or = JSON.parse(
			String(
				buildPayload({
					...base('openai'),
					url: 'https://openrouter.ai/api/v1/chat/completions',
					thinkingMode: 'on',
				}).init.body,
			),
		)
		expect(or.reasoning).toEqual({ enabled: true })

		const claudeLegacy = JSON.parse(
			String(
				buildPayload({ ...base('anthropic'), model: 'claude-sonnet-4-5', thinkingMode: 'on' }).init
					.body,
			),
		)
		expect(claudeLegacy.thinking).toEqual({ type: 'enabled', budget_tokens: 2048 })
		expect(claudeLegacy).not.toHaveProperty('temperature')
		const claudeModern = JSON.parse(
			String(
				buildPayload({ ...base('anthropic'), model: 'claude-opus-4-8', thinkingMode: 'on' }).init
					.body,
			),
		)
		expect(claudeModern.thinking).toEqual({ type: 'adaptive' })

		const gemini = JSON.parse(
			String(
				buildPayload({ ...base('gemini'), model: 'gemini-2.5-flash', thinkingMode: 'on' }).init
					.body,
			),
		)
		expect(gemini.generationConfig.thinkingConfig).toEqual({ thinkingBudget: -1 })
	})
})

it('omits sampling params and uses max_completion_tokens for OpenAI reasoning models', () => {
	for (const thinkingMode of ['off', 'on', 'default'] as const) {
		const opts = {
			...base('openai'),
			model: 'gpt-5',
			maxTokens: 1024,
			thinkingMode,
		}
		const body = JSON.parse(String(buildPayload(opts).init.body))
		expect(body).not.toHaveProperty('temperature')
		expect(body).not.toHaveProperty('top_p')
		expect(body).not.toHaveProperty('frequency_penalty')
		expect(body).not.toHaveProperty('presence_penalty')
		expect(body).not.toHaveProperty('max_tokens')
		expect(body.max_completion_tokens).toBe(1024)
		if (thinkingMode === 'off') expect(body.reasoning_effort).toBe('low')
	}
	for (const model of ['o1-mini', 'o3', 'o4-mini']) {
		const body = JSON.parse(String(buildPayload({ ...base('openai'), model }).init.body))
		expect(body).not.toHaveProperty('temperature')
	}
})

it('clamps sampling parameters to provider-accepted ranges and ignores non-finite values', () => {
	const sampling = defaultSampling()
	sampling.temperature.value = 1.5
	sampling.top_p.value = 1.5
	sampling.frequency_penalty.value = 5
	sampling.presence_penalty.value = -5

	const anthropic = samplingParams(sampling, 'anthropic')
	expect(anthropic).toEqual({ temperature: 1, top_p: 1 })

	const openai = samplingParams(sampling, 'openai')
	expect(openai).toEqual({ temperature: 1.5, top_p: 1, frequency_penalty: 2, presence_penalty: -2 })

	sampling.temperature.value = NaN
	sampling.top_p.value = null as unknown as number
	const partial = samplingParams(sampling, 'openai')
	expect(partial).not.toHaveProperty('temperature')
	expect(partial).not.toHaveProperty('top_p')
})

describe('context images in payload', () => {
	const ctx = [{ mimeType: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,Q1RY' }]

	it('appends labelled context images for OpenAI text input', () => {
		const body = JSON.parse(
			String(buildPayload({ ...base('openai'), contextImages: ctx }).init.body),
		)
		const user = body.messages.find((m: { role: string }) => m.role === 'user')
		expect(user.content).toEqual([
			{ type: 'text', text: 'Aussage' },
			{ type: 'text', text: CONTEXT_IMAGES_LABEL },
			{ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,Q1RY' } },
		])
	})

	it('omits context images when none are provided', () => {
		const body = JSON.parse(String(buildPayload(base('openai')).init.body))
		const user = body.messages.find((m: { role: string }) => m.role === 'user')
		expect(user.content).toBe('Aussage')
	})

	it('appends context image blocks for Anthropic and parts for Gemini', () => {
		const anthropic = JSON.parse(
			String(buildPayload({ ...base('anthropic'), contextImages: ctx }).init.body),
		)
		const aContent = anthropic.messages[0].content
		expect(aContent[0]).toEqual({ type: 'text', text: 'Aussage' })
		expect(aContent[1]).toEqual({ type: 'text', text: CONTEXT_IMAGES_LABEL })
		expect(aContent[2].type).toBe('image')
		expect(aContent[2].source.data).toBe('Q1RY')

		const gemini = JSON.parse(
			String(buildPayload({ ...base('gemini'), contextImages: ctx }).init.body),
		)
		const parts = gemini.contents[0].parts
		expect(parts[parts.length - 2]).toEqual({ text: CONTEXT_IMAGES_LABEL })
		expect(parts[parts.length - 1].inlineData.data).toBe('Q1RY')
	})
})
