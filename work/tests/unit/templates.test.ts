import { describe, expect, it } from 'vitest'
import {
	ENDPOINT_TEMPLATES,
	LOCAL_ENDPOINT_TEMPLATES,
	CLOUD_ENDPOINT_TEMPLATES,
} from '../../src/lib/ui/options/templates'
import { modelsUrlFor, sameOrigin } from '../../src/lib/run/providers/models'
import { buildPayload } from '../../src/lib/run/payload'
import { defaultSampling } from '../../src/lib/model/schema'

describe('endpoint templates', () => {
	it('has unique keys across local and cloud groups', () => {
		const keys = ENDPOINT_TEMPLATES.map((t) => t.key)
		expect(new Set(keys).size).toBe(keys.length)
		expect(LOCAL_ENDPOINT_TEMPLATES.length).toBeGreaterThanOrEqual(12)
	})

	it('includes Splash, Strata and other common local engines on localhost', () => {
		const keys = LOCAL_ENDPOINT_TEMPLATES.map((t) => t.key)
		for (const key of [
			'ollama',
			'lmstudio',
			'splash',
			'strata',
			'llamacpp',
			'vllm',
			'sglang',
			'omlx',
			'localai',
			'jan',
			'gpt4all',
			'koboldcpp',
			'unsloth',
		]) {
			expect(keys).toContain(key)
		}
		for (const t of LOCAL_ENDPOINT_TEMPLATES) {
			const url = new URL(t.url)
			expect(url.protocol).toBe('http:')
			expect(url.hostname).toBe('localhost')
			expect(t.local).toBe(true)
			expect(t.apiType).toBe('openai')
			expect(t.rolePlacement).toBe('inline')
			expect(t.canProcessVideo).toBe(false)
		}
	})

	it('derives a same-origin model directory URL for every local template', () => {
		for (const t of LOCAL_ENDPOINT_TEMPLATES) {
			const modelsUrl = modelsUrlFor({ url: t.url, apiType: t.apiType })
			expect(modelsUrl).not.toBe('')
			expect(sameOrigin(t.url, modelsUrl)).toBe(true)
		}
		expect(
			modelsUrlFor({
				url: LOCAL_ENDPOINT_TEMPLATES.find((t) => t.key === 'splash')!.url,
				apiType: 'openai',
			}),
		).toBe('http://localhost:8000/v1/models')
		expect(modelsUrlFor({ url: 'http://localhost:11434/api/chat', apiType: 'openai' })).toBe(
			'http://localhost:11434/api/tags',
		)
	})

	it('uses the OpenAI-compatible endpoint for Ollama so payloads match apiType', () => {
		const ollama = LOCAL_ENDPOINT_TEMPLATES.find((t) => t.key === 'ollama')!
		expect(ollama.url).toBe('http://localhost:11434/v1/chat/completions')
		const body = JSON.parse(
			String(
				buildPayload({
					apiType: ollama.apiType,
					url: ollama.url,
					model: ollama.model,
					apiKey: '',
					systemText: 'Sys',
					userText: 'Hallo',
					sampling: defaultSampling(),
					rolePlacement: 'system',
					input: { kind: 'text', text: 'Hallo', source: 'typed', edited: false },
					media: { mimeType: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,AAAA' },
					medias: [{ mimeType: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,AAAA' }],
				}).init.body,
			),
		)
		expect(typeof body.temperature).toBe('number')
		expect(body.think).toBeUndefined()
	})

	it('marks only local templates with local: true', () => {
		for (const t of CLOUD_ENDPOINT_TEMPLATES) expect(t.local).toBeFalsy()
	})
})
