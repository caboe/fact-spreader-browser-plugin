import { test, expect } from '@playwright/test'
import { FakeProvider } from '../support/FakeProvider'
import * as h from './helpers'

async function settingsOf(
	worker: import('@playwright/test').Worker,
): Promise<{ settings: Record<string, unknown> }> {
	return worker.evaluate(async () => {
		const raw = await chrome.storage.local.get([
			'fs:endpoints',
			'fs:roles',
			'fs:defaults',
			'fs:ragEndpoints',
			'fs:ui',
		])
		return { settings: raw }
	})
}

test('first install opens the options intro and dismissing stores hasSeenIntroduction in fs:ui', async () => {
	const { context, worker, extensionId } = await h.launchExtension()
	try {
		await expect
			.poll(() =>
				context
					.pages()
					.map((p) => p.url())
					.join('|'),
			)
			.toContain('options.html#intro')
		const page = context.pages().find((p) => p.url().includes('options.html'))!
		await expect(page.locator('[data-testid="intro"]')).toBeVisible()
		await page.click('[data-testid="intro-start"]')
		await expect(page.locator('[data-testid="intro"]')).toHaveCount(0)
		const state = await settingsOf(worker)
		expect((state.settings['fs:ui'] as { hasSeenIntroduction: boolean }).hasSeenIntroduction).toBe(
			true,
		)
		expect((await h.send(page, { type: 'getSnapshot', tabId: 0 })).ok).toBe(true)
		expect(extensionId.length).toBeGreaterThan(0)
	} finally {
		await context.close()
	}
})

test('ui language can be overridden in settings and switched back to automatic', async () => {
	const { context, worker, extensionId } = await h.launchExtension()
	try {
		const page = await context.newPage()
		await page.goto('chrome-extension://' + extensionId + '/options.html')
		await page.waitForSelector('[data-testid="options-title"]')

		const select = page.locator('[data-testid="ui-language-select"]')
		await expect(select).toHaveValue('auto')

		await select.selectOption('fr')
		await expect(page.locator('#language-heading')).toHaveText('Langue')
		await expect(page.locator('html')).toHaveAttribute('lang', 'fr')
		await expect(select).toHaveValue('fr')
		await expect
			.poll(async () => {
				const state = await settingsOf(worker)
				return (state.settings['fs:ui'] as { language?: string }).language
			})
			.toBe('fr')

		// Open popup afterwards: it must start in the overridden language.
		const popup = await h.openPopup(context, extensionId, 0)
		await expect(popup.locator('[data-testid="popup-options-btn"]')).toHaveText('Paramètres')
		await expect(popup.locator('html')).toHaveAttribute('lang', 'fr')
		await popup.close()

		const uiLang = await worker.evaluate(() => chrome.i18n.getUILanguage())
		const browserLocale =
			['de', 'es', 'fr', 'pt'].find((l) => uiLang.toLowerCase().startsWith(l)) ?? 'en'
		const headings: Record<string, string> = {
			en: 'Language',
			de: 'Sprache',
			es: 'Idioma',
			fr: 'Langue',
			pt: 'Idioma',
		}

		await page.selectOption('[data-testid="ui-language-select"]', 'auto')
		await expect(page.locator('#language-heading')).toHaveText(headings[browserLocale])
		await expect(page.locator('html')).toHaveAttribute('lang', browserLocale)
	} finally {
		await context.close()
	}
})

test('endpoint form: template, model fetch, test and save', async () => {
	const provider = new FakeProvider()
	await provider.start()
	const { context, worker, extensionId } = await h.launchExtension()
	try {
		const page = await context.newPage()
		await page.goto('chrome-extension://' + extensionId + '/options.html')
		await page.click('[data-testid="endpoint-add"]')
		await page.selectOption('[data-testid="endpoint-template"]', 'openRouter')
		await expect(page.locator('[data-testid="endpoint-title"]')).toHaveValue('OpenRouter')
		await page.fill('[data-testid="endpoint-url"]', provider.baseUrl + '/v1/chat/completions')
		await page.fill('[data-testid="endpoint-model"]', 'fake-model')

		await page.click('[data-testid="endpoint-load-models"]')
		await expect(page.locator('[data-testid="model-picker"]')).toBeVisible()
		await page.click('[data-testid="endpoint-test"]')
		await expect(page.locator('[data-testid="endpoint-form"]')).toContainText('ms')

		await page.click('[data-testid="endpoint-save"]')
		await expect
			.poll(async () => {
				const state = await settingsOf(worker)
				const endpoints = state.settings['fs:endpoints'] as { list: unknown[]; selectedId: string }
				return endpoints.list.length
			})
			.toBe(1)
		const state = await settingsOf(worker)
		const endpoints = state.settings['fs:endpoints'] as {
			list: { title: string; url: string; model: string }[]
		}
		expect(endpoints.list[0].title).toBe('OpenRouter')
		expect(endpoints.list[0].url).toBe(provider.baseUrl + '/v1/chat/completions')

		await page.click('[data-testid="endpoint-edit"]')
		await page.fill('[data-testid="endpoint-title"]', 'Umbenannt')
		await page.click('[data-testid="endpoint-save"]')
		await expect
			.poll(async () => {
				const s = await settingsOf(worker)
				return (s.settings['fs:endpoints'] as { list: { title: string }[] }).list[0].title
			})
			.toBe('Umbenannt')

		page.once('dialog', (dialog) => void dialog.accept())
		await page.click('[data-testid="endpoint-remove"]')
		await expect
			.poll(async () => {
				const s = await settingsOf(worker)
				return (s.settings['fs:endpoints'] as { list: unknown[] }).list.length
			})
			.toBe(0)
	} finally {
		await context.close()
		await provider.stop()
	}
})

test('models load automatically once a provider URL is entered', async () => {
	const provider = new FakeProvider()
	await provider.start()
	const { context, extensionId } = await h.launchExtension()
	try {
		const page = await context.newPage()
		await page.goto('chrome-extension://' + extensionId + '/options.html')
		await page.click('[data-testid="endpoint-add"]')
		await expect(page.locator('[data-testid="model-picker"]')).toHaveCount(0)

		// No click on "Load models": entering the URL alone must fetch all models.
		await page.fill('[data-testid="endpoint-url"]', provider.baseUrl + '/v1/chat/completions')
		const picker = page.locator('[data-testid="model-picker"]')
		await expect(picker).toBeVisible()
		await expect(picker.locator('option')).toHaveCount(2)
		await expect(page.locator('[data-testid="endpoint-model"]')).toHaveValue('fake-model')

		// Changing the model directory URL reloads automatically as well.
		provider.routes.set('/custom/models', (_req, res) =>
			provider.json(res, 200, {
				data: [{ id: 'custom-1' }, { id: 'custom-2' }, { id: 'custom-3' }],
			}),
		)
		await page.fill('[data-testid="endpoint-models-url"]', provider.baseUrl + '/custom/models')
		await expect(picker.locator('option')).toHaveCount(3)
	} finally {
		await context.close()
		await provider.stop()
	}
})

test('roles: override, restore, custom role and template placeholder warning', async () => {
	const { context, worker, extensionId } = await h.launchExtension()
	try {
		const page = await context.newPage()
		page.on('dialog', (dialog) => void dialog.accept())
		await page.goto('chrome-extension://' + extensionId + '/options.html')

		await expect(page.locator('#role-text-scientist')).toBeHidden()
		await page.click('[data-testid="role-toggle-scientist"]')
		await expect(page.locator('#role-text-scientist')).toBeVisible()
		await page.fill('#role-text-scientist', 'Meine geänderte Rolle')
		await page.click('[data-testid="role-save-scientist"]')
		await expect
			.poll(async () => {
				const s = await settingsOf(worker)
				return (s.settings['fs:roles'] as { overrides: Record<string, string> }).overrides.scientist
			})
			.toBe('Meine geänderte Rolle')

		await page.click('[data-testid="role-restore-scientist"]')
		await expect
			.poll(async () => {
				const s = await settingsOf(worker)
				return (
					(s.settings['fs:roles'] as { overrides: Record<string, string> }).overrides.scientist ??
					null
				)
			})
			.toBeNull()

		await page.click('[data-testid="role-add"]')
		await page.fill('#role-id-0', '')
		await page.locator('#role-id-0').pressSequentially('meine-rolle')
		await expect(page.locator('#role-id-0')).toBeFocused()
		await expect(page.locator('#role-id-0')).toHaveValue('meine-rolle')
		await page.fill('#role-role-0', 'Eigener Rollentext')
		await page.click('[data-testid="role-save-custom"]')
		await expect
			.poll(async () => {
				const s = await settingsOf(worker)
				return (s.settings['fs:roles'] as { custom: { id: string }[] }).custom.length
			})
			.toBe(1)

		await page.click('[data-testid="role-template-toggle"]')
		await page.fill('[data-testid="role-template"]', 'Vorlage ohne Platzhalter')
		await expect(page.locator('[data-testid="role-template-warning"]')).toBeVisible()
		await page.click('[data-testid="role-template-save"]')
		await expect
			.poll(async () => {
				const s = await settingsOf(worker)
				return (s.settings['fs:roles'] as { templateOverride?: string }).templateOverride
			})
			.toBe('Vorlage ohne Platzhalter')
		await page.click('[data-testid="role-template-restore"]')
		await expect
			.poll(async () => {
				const s = await settingsOf(worker)
				return (s.settings['fs:roles'] as { templateOverride?: string }).templateOverride ?? null
			})
			.toBeNull()
	} finally {
		await context.close()
	}
})

test('sampling, word count, default role and RAG duplicate check', async () => {
	const { context, worker, extensionId } = await h.launchExtension()
	try {
		const page = await context.newPage()
		await page.goto('chrome-extension://' + extensionId + '/options.html')
		await page.fill('[data-testid="word-count-input"]', '42')
		await page.selectOption('[data-testid="default-role-select"]', 'scientist')
		await page.locator('[data-testid="sampling-temperature"] input[type="checkbox"]').uncheck()
		await page.click('[data-testid="sampling-save"]')
		await expect
			.poll(async () => {
				const s = await settingsOf(worker)
				return (s.settings['fs:defaults'] as { wordCount: number }).wordCount
			})
			.toBe(42)
		const s = await settingsOf(worker)
		const defaults = s.settings['fs:defaults'] as {
			roleId: string
			sampling: { temperature: { enabled: boolean } }
		}
		expect(defaults.roleId).toBe('scientist')
		expect(defaults.sampling.temperature.enabled).toBe(false)

		await page.click('[data-testid="rag-add"]')
		const cards = page.locator('[data-testid="rag-card"]')
		await expect(cards).toHaveCount(1)
		await cards.nth(0).locator('input').nth(0).fill('Wissen')
		await cards.nth(0).locator('input').nth(1).fill('https://rag.example.com/rag/query')
		await page.click('[data-testid="rag-save"]')

		await page.click('[data-testid="rag-add"]')
		await expect(cards).toHaveCount(2)
		await cards.nth(1).locator('input').nth(0).fill('Wissen')
		await page.click('[data-testid="rag-save"]')
		await expect(page.locator('[data-testid="rag-error"]')).toBeVisible()
	} finally {
		await context.close()
	}
})

test('local endpoint form: Splash origin hint and failed test troubleshooting', async () => {
	const { context, extensionId } = await h.launchExtension()
	try {
		const page = await context.newPage()
		await page.goto('chrome-extension://' + extensionId + '/options.html')
		await page.click('[data-testid="endpoint-add"]')

		// Unsloth Desktop template is available
		await page.selectOption('[data-testid="endpoint-template"]', 'unsloth')
		await expect(page.locator('[data-testid="endpoint-url"]')).toHaveValue(
			'http://localhost:8888/v1/chat/completions',
		)
		await expect(page.locator('[data-testid="endpoint-title"]')).toHaveValue(
			'Unsloth Desktop (Local)',
		)

		// Splash template shows a closed hint box with help icon
		await page.selectOption('[data-testid="endpoint-template"]', 'splash')
		await expect(page.locator('[data-testid="local-access-hint"]')).toBeVisible()
		await expect(page.locator('[data-testid="splash-command"]')).toBeHidden()
		await expect(
			page.locator('[data-testid="local-access-hint"] .fs-help-icon').first(),
		).toBeVisible()
		// Title and help icon sit on the same line next to the disclosure triangle
		const summaryBox = await page.locator('[data-testid="local-access-hint"] summary').boundingBox()
		const iconBox = await page
			.locator('[data-testid="local-access-hint"] summary .fs-help-icon')
			.boundingBox()
		expect(summaryBox).not.toBeNull()
		expect(iconBox).not.toBeNull()
		expect(summaryBox!.height).toBeLessThan(40)
		expect(Math.abs(iconBox!.y - summaryBox!.y)).toBeLessThan(12)

		// Opening via summary reveals Splash, Ollama and Unsloth help
		await page.locator('[data-testid="local-access-hint"] summary').click()
		await expect(page.locator('[data-testid="splash-command"]')).toContainText(
			`--allowed-origin chrome-extension://${extensionId}`,
		)
		await page.fill('[data-testid="endpoint-url"]', 'http://localhost:8001/v1/chat/completions')
		await expect(page.locator('[data-testid="splash-command"]')).toContainText('--port 8001')
		await expect(page.locator('[data-testid="unsloth-text"]')).toContainText('sk-unsloth-')
		await expect(page.locator('[data-testid="unsloth-command"]')).toHaveText(
			`UNSLOTH_CORS_ORIGINS="chrome-extension://${extensionId}"`,
		)

		// Close box manually, then a failing test on a closed localhost port reopens it with a hint
		await page.locator('[data-testid="local-access-hint"] summary').click()
		await expect(page.locator('[data-testid="splash-command"]')).toBeHidden()
		await page.fill('[data-testid="endpoint-url"]', 'http://localhost:9/v1/chat/completions')
		await page.click('[data-testid="endpoint-test"]')
		await expect(page.locator('[data-testid="endpoint-error"]')).toBeVisible()
		await expect(page.locator('[data-testid="local-trouble-hint"]')).toBeVisible()
		await expect(page.locator('[data-testid="local-origin"]')).toHaveText(
			`chrome-extension://${extensionId}`,
		)
		await expect(page.locator('[data-testid="splash-command"]')).toBeVisible()
	} finally {
		await context.close()
	}
})

test('max-tokens number input saves and clears without error, and role ids are validated and reset on delete', async () => {
	const { context, worker, extensionId } = await h.launchExtension()
	try {
		const page = await context.newPage()
		page.on('dialog', (dialog) => void dialog.accept())
		await page.goto('chrome-extension://' + extensionId + '/options.html')
		await page.waitForSelector('[data-testid="options-title"]')

		// 1. Typing and clearing maxTokens (Svelte 5 number binding -> number|null) never breaks save.
		await page.click('[data-testid="endpoint-add"]')
		await page.fill('[data-testid="endpoint-title"]', 'TokenTest')
		await page.fill('[data-testid="endpoint-url"]', 'https://api.example.com/v1/chat/completions')
		await page.fill('[data-testid="endpoint-model"]', 'gpt-5')
		await page.fill('[data-testid="endpoint-max-tokens"]', '1024')
		await page.click('[data-testid="endpoint-save"]')
		await expect
			.poll(async () => {
				const s = await settingsOf(worker)
				const list = (s.settings['fs:endpoints'] as { list: { maxTokens?: number }[] }).list
				return list[0]?.maxTokens
			})
			.toBe(1024)

		await page.click('[data-testid="endpoint-edit"]')
		await page.fill('[data-testid="endpoint-max-tokens"]', '')
		await page.click('[data-testid="endpoint-save"]')
		await expect(page.locator('[data-testid="endpoint-form"]')).toHaveCount(0)
		const endpointsState = await settingsOf(worker)
		const savedEndpoint = (
			(endpointsState.settings['fs:endpoints'] as { list: { maxTokens?: number }[] }).list[0] ?? {}
		).maxTokens
		expect(savedEndpoint).toBeUndefined()

		// 2. Duplicate/built-in role ids and empty ids are rejected with role-specific errors.
		const initialRoleId = await page.locator('[data-testid="default-role-select"]').inputValue()
		await page.click('[data-testid="role-add"]')
		await page.fill('#role-id-0', 'scientist')
		await page.fill('#role-role-0', 'Kollision mit Builtin')
		await page.click('[data-testid="role-save-custom"]')
		await expect(page.locator('[data-testid="role-save-custom"]')).toBeVisible()
		expect(await page.locator('[role="alert"]').allTextContents()).not.toContain(
			'Der API-Schlüssel ist ungültig.',
		)

		await page.fill('#role-id-0', '')
		await page.click('[data-testid="role-save-custom"]')
		await page.fill('#role-id-0', '  custom-sprint  ')
		await page.fill('#role-role-0', 'Eigene Rolle')
		await page.click('[data-testid="role-save-custom"]')
		await expect
			.poll(async () => {
				const s = await settingsOf(worker)
				return (s.settings['fs:roles'] as { custom: { id: string }[] }).custom.map((r) => r.id)
			})
			.toEqual(['custom-sprint'])

		// 3. Selecting the custom role and deleting it resets defaults.roleId to default.
		await page.selectOption('[data-testid="default-role-select"]', 'custom-sprint')
		await page.click('[data-testid="sampling-save"]')
		await expect
			.poll(async () => {
				const s = await settingsOf(worker)
				return (s.settings['fs:defaults'] as { roleId: string }).roleId
			})
			.toBe('custom-sprint')

		await page.click(
			'.fs-custom-role button:has-text("Löschen"), .fs-custom-role button:has-text("Delete")',
		)
		await expect
			.poll(async () => {
				const s = await settingsOf(worker)
				const custom = (s.settings['fs:roles'] as { custom: { id: string }[] }).custom
				const roleId = (s.settings['fs:defaults'] as { roleId: string }).roleId
				return { customCount: custom.length, roleId }
			})
			.toEqual({ customCount: 0, roleId: initialRoleId })
	} finally {
		await context.close()
	}
})

test('listModels does not overwrite concurrent endpoint edits or resurrect deleted endpoints', async () => {
	const provider = new FakeProvider()
	await provider.start()
	const { context, worker, extensionId } = await h.launchExtension()
	try {
		provider.routes.set('/v1/models', async (_req, res) => {
			await new Promise((r) => setTimeout(r, 500))
			provider.json(res, 200, { data: [{ id: 'late-model' }] })
		})
		const page = await context.newPage()
		await page.goto('chrome-extension://' + extensionId + '/options.html')
		await page.waitForSelector('[data-testid="options-title"]')
		const ep = h.makeEndpoint({ url: provider.baseUrl + '/v1/chat/completions', title: 'Original' })
		await h.saveEndpoint(page, ep)

		// 1. Concurrent rename during model fetch must survive.
		const firstFetch = h.send<{ ok: boolean }>(page, {
			type: 'listModels',
			endpointDraft: ep,
			force: true,
		})
		await new Promise((r) => setTimeout(r, 120))
		const renamed = { ...ep, title: 'Umbenannt waehrend Fetch' }
		expect(
			(
				await h.send<{ ok: boolean }>(page, {
					type: 'saveSettings',
					key: 'endpoints',
					value: { selectedId: ep.id, lastUsedId: ep.id, list: [renamed] },
				})
			).ok,
		).toBe(true)
		await firstFetch
		const afterRename = (await settingsOf(worker)).settings['fs:endpoints'] as {
			list: { title: string; models?: { list: string[] } | null }[]
		}
		expect(afterRename.list[0].title).toBe('Umbenannt waehrend Fetch')
		expect(afterRename.list[0].models?.list).toEqual(['late-model'])

		// 2. Deleting the endpoint during model fetch must not resurrect it.
		const secondFetch = h.send<{ ok: boolean }>(page, {
			type: 'listModels',
			endpointDraft: renamed,
			force: true,
		})
		await new Promise((r) => setTimeout(r, 120))
		await h.send(page, {
			type: 'saveSettings',
			key: 'endpoints',
			value: { selectedId: null, lastUsedId: null, list: [] },
		})
		await secondFetch
		const afterDelete = (await settingsOf(worker)).settings['fs:endpoints'] as {
			list: unknown[]
		}
		expect(afterDelete.list).toEqual([])
	} finally {
		await context.close()
		await provider.stop()
	}
})

test('saving one role does not discard unsaved edits in other role editors (no key remount)', async () => {
	const { context, extensionId } = await h.launchExtension()
	try {
		const page = await context.newPage()
		await page.goto('chrome-extension://' + extensionId + '/options.html')
		await page.waitForSelector('[data-testid="options-title"]')

		await page.click('[data-testid="role-template-toggle"]')
		const unsavedTemplate = 'UNGESPEICHERTE VORLAGE {roleStyle} {wordCount}'
		await page.fill('[data-testid="role-template"]', unsavedTemplate)

		// Save an unrelated builtin override.
		await page.click('[data-testid="role-toggle-satirist"]')
		await page.fill('#role-text-satirist', 'Geaenderter Satiriker')
		await page.click('[data-testid="role-save-satirist"]')

		// Template textarea must still hold the unsaved draft, and save button still usable.
		await expect(page.locator('[data-testid="role-template"]')).toHaveValue(unsavedTemplate)
	} finally {
		await context.close()
	}
})

test('RAG test button checks connectivity and saved RAG endpoints are queried on fact check without ragEndpointIds preset', async () => {
	const provider = new FakeProvider()
	await provider.start()
	const { context, worker, extensionId } = await h.launchExtension()
	try {
		const page = await context.newPage()
		await page.goto('chrome-extension://' + extensionId + '/options.html')
		const endpoint = h.makeEndpoint({ url: provider.baseUrl + '/v1/chat/completions' })
		await h.saveEndpoint(page, endpoint)

		await page.click('[data-testid="rag-add"]')
		const card = page.locator('[data-testid="rag-card"]').nth(0)
		await card.locator('input').nth(0).fill('Wissen')
		await card
			.locator('input')
			.nth(1)
			.fill(provider.baseUrl + '/rag/missing')
		await page.locator('[data-testid="rag-test"]').first().click()
		const testResult = page.locator('[data-testid="rag-test-result"]').first()
		await expect(testResult).toContainText('404')

		await card
			.locator('input')
			.nth(1)
			.fill(provider.baseUrl + '/rag/query')
		await page.locator('[data-testid="rag-test"]').first().click()
		await expect(testResult).toContainText('ms')
		expect(provider.countRequests('/rag/query')).toBe(1)

		// Pre-fill defaults with empty ragEndpointIds to prove the run uses the saved list.
		await h.saveDefaults(page, { useRag: true, ragEndpointIds: [] })
		await page.click('[data-testid="rag-save"]')
		await expect
			.poll(async () => {
				const s = await settingsOf(worker)
				return (s.settings['fs:defaults'] as { ragEndpointIds: string[] }).ragEndpointIds.length
			})
			.toBe(1)

		const article = await context.newPage()
		await article.goto(provider.baseUrl + '/test-page')
		const tabId = await h.getTabId(worker, provider.baseUrl)
		await h.send(page, {
			type: 'updateDraft',
			tabId,
			patch: { input: { kind: 'text', text: 'Welche Erde?', source: 'typed', edited: true } },
		})
		await h.send(page, { type: 'startRun', tabId })
		const result = await h.waitForRunState(worker, tabId, ['FINISHED', 'ERROR'])
		expect(result.state).toBe('FINISHED')
		expect(provider.countRequests('/rag/query')).toBeGreaterThanOrEqual(2)
		const chatCall = provider.requests.filter((r) => r.url === '/v1/chat/completions').pop()
		expect(chatCall?.body).toContain('RAG-Zusatzkontext')
	} finally {
		await context.close()
		await provider.stop()
	}
})

test('Fact Spreader Server /query endpoint works with the same uniform LightRAG RAG path (X-API-Key)', async () => {
	const provider = new FakeProvider()
	await provider.start()
	const forbidden = () =>
		provider.routes.set('/query', (_req, res) => {
			res.writeHead(403, {
				'content-type': 'application/problem+json',
				'access-control-allow-origin': '*',
				'access-control-allow-headers': '*',
			})
			res.end(
				JSON.stringify({
					title: 'Permission denied',
					status: 403,
					detail: 'The credential needs search:use.',
					code: 'permission_denied',
				}),
			)
		})
	const allowed = () =>
		provider.routes.set('/query', (_req, res) => {
			res.writeHead(200, {
				'content-type': 'application/json',
				'access-control-allow-origin': '*',
			})
			res.end(
				JSON.stringify({
					response: 'Quelle A | FS-RETRIEVAL-PASSAGE-XYZ',
				}),
			)
		})
	forbidden()

	const { context, worker, extensionId } = await h.launchExtension()
	try {
		const page = await context.newPage()
		await page.goto('chrome-extension://' + extensionId + '/options.html')
		await h.saveEndpoint(page, h.makeEndpoint({ url: provider.baseUrl + '/v1/chat/completions' }))

		await page.click('[data-testid="rag-add"]')
		const card = page.locator('[data-testid="rag-card"]').nth(0)
		await card.locator('input').nth(0).fill('Server')
		await card
			.locator('input')
			.nth(1)
			.fill(provider.baseUrl + '/query')
		await card.locator('input').nth(2).fill('fc_live_e2e_token')
		await card.locator('[data-testid="rag-test"]').click()
		const testResult = card.locator('[data-testid="rag-test-result"]')
		await expect(testResult).toContainText('403')
		await expect(testResult).toContainText('The credential needs search:use.')

		allowed()
		await card.locator('[data-testid="rag-test"]').click()
		await expect(testResult).toContainText('ms')
		const queryRequests = provider.requests.filter((r) => r.url === '/query')
		expect(queryRequests.length).toBe(2)
		expect(queryRequests[1].headers['x-api-key']).toBe('fc_live_e2e_token')
		expect(queryRequests[1].headers['authorization']).toBeUndefined()

		await page.click('[data-testid="rag-save"]')
		await expect
			.poll(async () => {
				const s = await settingsOf(worker)
				return (s.settings['fs:ragEndpoints'] as { list: unknown[] }).list.length
			})
			.toBe(1)

		const article = await context.newPage()
		await article.goto(provider.baseUrl + '/test-page')
		const tabId = await h.getTabId(worker, provider.baseUrl)
		await h.send(page, {
			type: 'updateDraft',
			tabId,
			patch: {
				input: { kind: 'text', text: 'Steigen die Mieten?', source: 'typed', edited: true },
			},
		})
		await h.send(page, { type: 'startRun', tabId })
		const result = await h.waitForRunState(worker, tabId, ['FINISHED', 'ERROR'])
		expect(result.state).toBe('FINISHED')
		const afterRun = provider.requests.filter((r) => r.url === '/query')
		expect(afterRun.length).toBe(3)
		expect(afterRun[2].headers['x-api-key']).toBe('fc_live_e2e_token')
		const chatCall = provider.requests.filter((r) => r.url === '/v1/chat/completions').pop()
		expect(chatCall?.body).toContain('FS-RETRIEVAL-PASSAGE-XYZ')
	} finally {
		await context.close()
		await provider.stop()
	}
})
