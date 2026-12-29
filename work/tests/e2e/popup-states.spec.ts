import { test, expect } from '@playwright/test'
import { FakeProvider } from '../support/FakeProvider'
import * as h from './helpers'

test('gear button opens the options tab and reset clears the draft', async () => {
	const provider = new FakeProvider()
	await provider.start()
	const { context, worker, extensionId } = await h.launchExtension()
	try {
		const page = await context.newPage()
		await page.goto(provider.baseUrl + '/test-page')
		const tabId = await h.getTabId(worker, provider.baseUrl)
		const popup = await h.openPopup(context, extensionId, tabId)
		await h.send(popup, {
			type: 'updateDraft',
			tabId,
			patch: { input: { kind: 'text', text: 'Etwas Text', source: 'typed', edited: true } },
		})
		await expect(popup.locator('[data-testid="popup-input"]')).toHaveValue('Etwas Text')

		await expect(popup.locator('[data-testid="popup-empty-hint"]')).toHaveCount(0)
		await popup.click('[data-testid="popup-reset-btn"]')
		await expect(popup.locator('[data-testid="popup-input"]')).toHaveValue('')
		await expect(popup.locator('[data-testid="popup-empty-hint"]')).toBeVisible()
		await expect(popup.locator('[data-testid="popup-check-btn"]')).toHaveCount(0)
		await expect(popup.locator('[data-testid="popup-reset-btn"]')).toHaveCount(0)
		await expect(popup.locator('[data-testid="popup-regionpick-btn"]')).toHaveCount(0)

		await popup.fill('[data-testid="popup-input"]', 'Neue Aussage')
		await expect(popup.locator('[data-testid="popup-check-btn"]')).toBeVisible()
		await expect(popup.locator('[data-testid="popup-reset-btn"]')).toBeVisible()
		await expect(popup.locator('[data-testid="popup-empty-hint"]')).toHaveCount(0)
		const after = await worker.evaluate(async (id: number) => {
			const raw = await chrome.storage.session.get('fs:drafts')
			return (raw['fs:drafts'] ?? {})[String(id)] ?? null
		}, tabId)
		expect(after).toBeNull()

		await popup.click('[data-testid="popup-options-btn"]')
		await expect
			.poll(() =>
				context
					.pages()
					.map((p) => p.url())
					.join('|'),
			)
			.toContain('options.html')
	} finally {
		await context.close()
		await provider.stop()
	}
})

test('badge shows an ellipsis during the run, stays until seen, then clears', async () => {
	const provider = new FakeProvider()
	await provider.start()
	const { context, worker, extensionId } = await h.launchExtension()
	try {
		const page = await context.newPage()
		await page.goto(provider.baseUrl + '/test-page')
		const tabId = await h.getTabId(worker, provider.baseUrl)
		const popup = await h.openPopup(context, extensionId, tabId)
		await h.saveEndpoint(popup, h.makeEndpoint({ url: provider.baseUrl + '/v1/chat/completions' }))
		provider.routes.set('/v1/chat/completions', (_req, res) =>
			provider.sseSlow(
				res,
				['data: {"choices":[{"delta":{"content":"x"}}]}\n\n', 'data: [DONE]\n\n'],
				250,
			),
		)
		await h.send(popup, {
			type: 'updateDraft',
			tabId,
			patch: { input: { kind: 'text', text: 'Badge Test', source: 'typed', edited: true } },
		})
		await popup.click('[data-testid="popup-check-btn"]')
		await expect
			.poll(async () =>
				worker.evaluate(async (id: number) => chrome.action.getBadgeText({ tabId: id }), tabId),
			)
			.toBe('…')
		await popup.close()
		await expect
			.poll(async () =>
				worker.evaluate(async (id: number) => {
					const raw = await chrome.storage.session.get('fs:drafts')
					const d = (raw['fs:drafts'] ?? {})[String(id)] as
						| { result?: { state?: string } }
						| undefined
					return d?.result?.state ?? null
				}, tabId),
			)
			.toBe('FINISHED')
		await expect
			.poll(async () =>
				worker.evaluate(async (id: number) => chrome.action.getBadgeText({ tabId: id }), tabId),
			)
			.toBe('…')
		const again = await h.openPopup(context, extensionId, tabId)
		await expect(again.locator('[data-testid="popup-result"]')).toContainText('x')
		await expect
			.poll(async () =>
				worker.evaluate(async (id: number) => chrome.action.getBadgeText({ tabId: id }), tabId),
			)
			.toBe('')
	} finally {
		await context.close()
		await provider.stop()
	}
})

test('a run in another tab shows a banner with jump and abort; tab switch keeps the result', async () => {
	const provider = new FakeProvider()
	await provider.start()
	const { context, worker, extensionId } = await h.launchExtension()
	try {
		const pageA = await context.newPage()
		await pageA.goto(provider.baseUrl + '/test-page')
		const tabA = await h.getTabId(worker, provider.baseUrl)
		const popupA = await h.openPopup(context, extensionId, tabA)
		await h.saveEndpoint(popupA, h.makeEndpoint({ url: provider.baseUrl + '/v1/chat/completions' }))
		provider.routes.set('/v1/chat/completions', (_req, res) =>
			provider.sseSlow(
				res,
				[
					'data: {"choices":[{"delta":{"content":"A "}}]}\n\n',
					'data: {"choices":[{"delta":{"content":"B"}}]}\n\n',
					'data: [DONE]\n\n',
				],
				300,
			),
		)
		await h.send(popupA, {
			type: 'updateDraft',
			tabId: tabA,
			patch: { input: { kind: 'text', text: 'Tab A', source: 'typed', edited: true } },
		})
		await popupA.click('[data-testid="popup-check-btn"]')
		await expect
			.poll(async () =>
				worker.evaluate(async (id: number) => {
					const raw = await chrome.storage.session.get('fs:drafts')
					return (
						((raw['fs:drafts'] ?? {})[String(id)] as { result?: { state?: string } } | undefined)
							?.result?.state ?? null
					)
				}, tabA),
			)
			.toBe('STREAMING')

		const pageB = await context.newPage()
		await pageB.goto(provider.baseUrl + '/test-page?b=1')
		const tabB = await h.getTabId(worker, provider.baseUrl + '/test-page?b=1')
		const popupB = await h.openPopup(context, extensionId, tabB)
		await expect(popupB.locator('[data-testid="other-tab-banner"]')).toBeVisible()
		await popupB.click('[data-testid="other-tab-view"]')

		await expect
			.poll(async () =>
				worker.evaluate(async (id: number) => {
					const raw = await chrome.storage.session.get('fs:drafts')
					return (
						((raw['fs:drafts'] ?? {})[String(id)] as { result?: { state?: string } } | undefined)
							?.result?.state ?? null
					)
				}, tabA),
			)
			.toBe('FINISHED')
		await popupA.reload()
		await expect(popupA.locator('[data-testid="popup-result"]')).toContainText('A')
	} finally {
		await context.close()
		await provider.stop()
	}
})

test('thinking toggle defaults to off and switches request thinking mode', async () => {
	const provider = new FakeProvider()
	await provider.start()
	const { context, worker, extensionId } = await h.launchExtension()
	try {
		const page = await context.newPage()
		await page.goto(provider.baseUrl + '/test-page')
		const tabId = await h.getTabId(worker, provider.baseUrl)
		const popup = await h.openPopup(context, extensionId, tabId)
		await h.saveEndpoint(popup, h.makeEndpoint({ url: provider.baseUrl + '/v1/chat/completions' }))
		await h.send(popup, {
			type: 'updateDraft',
			tabId,
			patch: { input: { kind: 'text', text: 'Aussage', source: 'typed', edited: true } },
		})
		await popup.reload()
		const toggle = popup.locator('[data-testid="popup-thinking-toggle"]')
		await expect(toggle).toBeVisible()
		await expect(toggle).not.toBeChecked()

		await popup.click('[data-testid="popup-check-btn"]')
		const firstRunResult = await h.waitForRunState(worker, tabId, ['FINISHED'])
		expect(firstRunResult.state).toBe('FINISHED')
		expect((firstRunResult.result as { text: string }).text).toContain('Das ist die Antwort.')
		const firstBody = JSON.parse(
			provider.requests.filter((r) => r.url === '/v1/chat/completions').pop()!.body,
		)
		expect(firstBody.enable_thinking).toBe(false)

		await toggle.check()
		await expect(toggle).toBeChecked()
		await expect
			.poll(async () =>
				worker.evaluate(async (id: number) => {
					const raw = await chrome.storage.session.get('fs:drafts')
					return (
						((raw['fs:drafts'] ?? {})[String(id)] as { thinking?: boolean } | undefined)
							?.thinking ?? false
					)
				}, tabId),
			)
			.toBe(true)

		await popup.click('[data-testid="popup-check-btn"]')
		await expect.poll(() => provider.countRequests('/v1/chat/completions')).toBe(2)
		const secondRunResult = await h.waitForRunState(worker, tabId, ['FINISHED'])
		expect(secondRunResult.state).toBe('FINISHED')
		expect((secondRunResult.result as { text: string }).text).toContain('Das ist die Antwort.')
		const secondBody = JSON.parse(
			provider.requests.filter((r) => r.url === '/v1/chat/completions').pop()!.body,
		)
		expect(secondBody).not.toHaveProperty('enable_thinking')
	} finally {
		await context.close()
		await provider.stop()
	}
})

test('answer length slider ranges from 10 to 200 words and persists into prompt', async () => {
	const provider = new FakeProvider()
	await provider.start()
	const { context, worker, extensionId } = await h.launchExtension()
	try {
		const page = await context.newPage()
		await page.goto(provider.baseUrl + '/test-page')
		const tabId = await h.getTabId(worker, provider.baseUrl)
		const popup = await h.openPopup(context, extensionId, tabId)
		await h.saveEndpoint(popup, h.makeEndpoint({ url: provider.baseUrl + '/v1/chat/completions' }))
		await h.send(popup, {
			type: 'updateDraft',
			tabId,
			patch: { input: { kind: 'text', text: 'Aussage', source: 'typed', edited: true } },
		})
		await popup.reload()

		const slider = popup.locator('[data-testid="popup-word-count-slider"]')
		await expect(slider).toBeVisible()
		await expect(slider).toHaveAttribute('min', '10')
		await expect(slider).toHaveAttribute('max', '200')

		await slider.fill('120')
		await expect(popup.locator('[data-testid="popup-word-count-value"]')).toContainText('120')
		await expect
			.poll(async () =>
				worker.evaluate(async () => {
					const raw = await chrome.storage.local.get('fs:defaults')
					return (raw['fs:defaults'] as { wordCount?: number } | undefined)?.wordCount
				}),
			)
			.toBe(120)

		await popup.click('[data-testid="popup-check-btn"]')
		const sliderRunResult = await h.waitForRunState(worker, tabId, ['FINISHED'])
		expect(sliderRunResult.state).toBe('FINISHED')
		expect((sliderRunResult.result as { text: string }).text).toContain('Das ist die Antwort.')
		const body = JSON.parse(
			provider.requests.filter((r) => r.url === '/v1/chat/completions').pop()!.body,
		)
		const systemMsg = body.messages.find((m: { role: string }) => m.role === 'system')
		expect(systemMsg.content).toContain('120')
	} finally {
		await context.close()
		await provider.stop()
	}
})

test('role selector switches the active role used for runs', async () => {
	const provider = new FakeProvider()
	await provider.start()
	const { context, worker, extensionId } = await h.launchExtension()
	try {
		const page = await context.newPage()
		await page.goto(provider.baseUrl + '/test-page')
		const tabId = await h.getTabId(worker, provider.baseUrl)
		const popup = await h.openPopup(context, extensionId, tabId)
		await h.saveEndpoint(popup, h.makeEndpoint({ url: provider.baseUrl + '/v1/chat/completions' }))
		await h.send(popup, {
			type: 'updateDraft',
			tabId,
			patch: { input: { kind: 'text', text: 'Aussage', source: 'typed', edited: true } },
		})
		await popup.reload()

		const select = popup.locator('[data-testid="popup-role-select"]')
		await expect(select).toBeVisible()
		await expect(select.locator('option')).toContainText(['satirist', 'scientist'])
		await expect(select).toHaveValue('satirist')

		await select.selectOption('scientist')
		await expect
			.poll(async () =>
				worker.evaluate(async () => {
					const raw = await chrome.storage.local.get('fs:defaults')
					return (raw['fs:defaults'] as { roleId?: string } | undefined)?.roleId
				}),
			)
			.toBe('scientist')

		await popup.click('[data-testid="popup-check-btn"]')
		const roleRunResult = await h.waitForRunState(worker, tabId, ['FINISHED'])
		expect(roleRunResult.state).toBe('FINISHED')
		expect((roleRunResult.result as { text: string }).text).toContain('Das ist die Antwort.')
		const body = JSON.parse(
			provider.requests.filter((r) => r.url === '/v1/chat/completions').pop()!.body,
		)
		const systemMsg = body.messages.find((m: { role: string }) => m.role === 'system')
		expect(systemMsg.content).toContain('objective Research Analyst')
		expect(systemMsg.content).not.toContain('quick-witted debate expert')
		const draft = (await h.readDraft(worker, tabId)) as {
			result?: { roleName?: string }
		} | null
		expect(draft?.result?.roleName).toBe('scientist')
	} finally {
		await context.close()
		await provider.stop()
	}
})

test('thinking details open while reasoning streams and collapse when answer arrives', async () => {
	const provider = new FakeProvider()
	await provider.start()
	const { context, worker, extensionId } = await h.launchExtension()
	try {
		const page = await context.newPage()
		await page.goto(provider.baseUrl + '/test-page')
		const tabId = await h.getTabId(worker, provider.baseUrl)
		const popup = await h.openPopup(context, extensionId, tabId)
		await h.saveEndpoint(popup, h.makeEndpoint({ url: provider.baseUrl + '/v1/chat/completions' }))
		provider.routes.set('/v1/chat/completions', (_req, res) =>
			provider.sseSlow(
				res,
				[
					'data: {"choices":[{"delta":{"reasoning":"Denken A "}}]}\n\n',
					'data: {"choices":[{"delta":{"reasoning":"Denken B"}}]}\n\n',
					'data: {"choices":[{"delta":{"content":"Antwort"}}]}\n\n',
					'data: [DONE]\n\n',
				],
				350,
			),
		)
		await h.send(popup, {
			type: 'updateDraft',
			tabId,
			patch: { input: { kind: 'text', text: 'Aussage', source: 'typed', edited: true } },
		})
		await popup.click('[data-testid="popup-check-btn"]')

		const details = popup.locator('[data-testid="popup-thinking-details"]')
		await expect(details).toHaveJSProperty('open', true)
		await h.waitForRunState(worker, tabId, ['FINISHED'])
		await expect(details).toHaveJSProperty('open', false)

		await popup.locator('[data-testid="popup-thinking-details"] summary').click()
		await expect(details).toHaveJSProperty('open', true)
		await expect(popup.locator('[data-testid="popup-reasoning"]')).toContainText(
			'Denken A Denken B',
		)
	} finally {
		await context.close()
		await provider.stop()
	}
})

test('optional context is collapsed by default and shows word count or empty', async () => {
	const provider = new FakeProvider()
	await provider.start()
	const { context, worker, extensionId } = await h.launchExtension()
	try {
		const page = await context.newPage()
		await page.goto(provider.baseUrl + '/test-page')
		const tabId = await h.getTabId(worker, provider.baseUrl)
		const popup = await h.openPopup(context, extensionId, tabId)

		const details = popup.locator('[data-testid="popup-context-details"]')
		await expect(details).toHaveJSProperty('open', false)
		await expect(details.locator('summary')).toContainText('Optional Context')
		await expect(popup.locator('[data-testid="popup-context-count"]')).toHaveText('empty')
		await expect(popup.locator('[data-testid="popup-context"]')).toBeHidden()

		await details.locator('summary').click()
		await expect(details).toHaveJSProperty('open', true)
		await popup.locator('[data-testid="popup-context"]').fill('Berlin im Jahr 2024')
		await expect(popup.locator('[data-testid="popup-context-count"]')).toHaveText('4 words')

		await expect
			.poll(async () =>
				worker.evaluate(async (id: number) => {
					const raw = await chrome.storage.session.get('fs:drafts')
					return (raw['fs:drafts'] ?? {})[String(id)]?.context ?? null
				}, tabId),
			)
			.toEqual({ enabled: true, text: 'Berlin im Jahr 2024' })

		await popup.close()
		const reopened = await h.openPopup(context, extensionId, tabId)
		await expect(reopened.locator('[data-testid="popup-context-details"]')).toHaveJSProperty(
			'open',
			false,
		)
		await expect(reopened.locator('[data-testid="popup-context-count"]')).toHaveText('4 words')
	} finally {
		await context.close()
		await provider.stop()
	}
})
