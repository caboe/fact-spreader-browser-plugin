import { test, expect } from '@playwright/test'
import { FakeProvider } from '../support/FakeProvider'
import * as h from './helpers'

type DraftInfo = {
	input?: { kind?: string; text?: string; mediaId?: string; mediaIds?: string[] }
	manualText?: string
	context?: { enabled?: boolean; text?: string; mediaIds?: string[] }
	result?: { state?: string; runId?: string; text?: string }
} | null

async function draftOf(
	worker: import('@playwright/test').Worker,
	tabId: number,
): Promise<DraftInfo> {
	return worker.evaluate(async (id: number) => {
		const raw = await chrome.storage.session.get('fs:drafts')
		const drafts = (raw['fs:drafts'] ?? {}) as Record<string, unknown>
		return (drafts[String(id)] ?? null) as DraftInfo
	}, tabId)
}

test('page selection prefills an empty tab; an existing draft is not overwritten and can take the selection', async () => {
	const provider = new FakeProvider()
	await provider.start()
	const { context, worker, extensionId } = await h.launchExtension()
	try {
		const page = await context.newPage()
		await page.goto(provider.baseUrl + '/test-page')
		await page.evaluate(() => {
			const range = document.createRange()
			const claim = document.getElementById('claim')!
			range.selectNodeContents(claim)
			const sel = window.getSelection()!
			sel.removeAllRanges()
			sel.addRange(range)
		})
		const tabId = await h.getTabId(worker, provider.baseUrl)
		const popup = await h.openPopup(context, extensionId, tabId)
		await expect(popup.locator('[data-testid="popup-page-text"]')).toContainText(
			'Die Erde ist rund.',
		)
		await expect(popup.locator('[data-testid="popup-input"]')).not.toBeVisible()
		await expect(popup.locator('[data-testid="popup-source-line"]')).toContainText('127.0.0.1')
		// Draft matches the page selection: the takeover box is hidden.
		await expect(popup.locator('[data-testid="selection-offer-box"]')).not.toBeVisible()

		// Switching to own text input reveals the editable textarea prefilled with the text.
		await popup.click('[data-testid="popup-mode-manual"]')
		await expect(popup.locator('[data-testid="popup-input"]')).toHaveValue('Die Erde ist rund.')
		await expect(popup.locator('[data-testid="popup-page-selection"]')).not.toBeVisible()

		await h.send(popup, {
			type: 'updateDraft',
			tabId,
			patch: { input: { text: 'Eigener Text', edited: true, source: 'typed' } },
		})
		await expect(popup.locator('[data-testid="use-selection-btn"]')).toBeVisible()
		await expect(popup.locator('[data-testid="popup-input"]')).toHaveValue('Eigener Text')

		// No single word on the button is broken across multiple lines.
		const splitWords = await popup.locator('[data-testid="use-selection-btn"]').evaluate((btn) => {
			const text = btn.textContent ?? ''
			const broken: string[] = []
			for (const match of text.matchAll(/\S+/g)) {
				const range = document.createRange()
				range.setStart(btn.firstChild!, match.index ?? 0)
				range.setEnd(btn.firstChild!, (match.index ?? 0) + match[0].length)
				if (range.getClientRects().length !== 1) broken.push(match[0])
			}
			return broken
		})
		expect(splitWords).toEqual([])

		await popup.click('[data-testid="use-selection-btn"]')
		await expect(popup.locator('[data-testid="popup-page-text"]')).toContainText(
			'Die Erde ist rund.',
		)
		await expect(popup.locator('[data-testid="popup-input"]')).not.toBeVisible()
		await expect(popup.locator('[data-testid="selection-offer-box"]')).not.toBeVisible()
	} finally {
		await context.close()
		await provider.stop()
	}
})

test('page selection containing both text and an image is combined, and manual text or non-vision models send text only', async () => {
	const provider = new FakeProvider()
	await provider.start()
	const { context, worker, extensionId } = await h.launchExtension()

	const lastUserContent = (): unknown => {
		const chats = provider.requests.filter((r) => r.url === '/v1/chat/completions')
		const body = JSON.parse(chats[chats.length - 1].body) as {
			messages: { role: string; content: unknown }[]
		}
		return body.messages.filter((m) => m.role === 'user').pop()?.content
	}

	const runAndWait = async (
		popup: import('@playwright/test').Page,
		tabId: number,
	): Promise<void> => {
		const prevRunId = (await draftOf(worker, tabId))?.result?.runId ?? ''
		await popup.click('[data-testid="popup-check-btn"]')
		await expect
			.poll(async () => {
				const r = (await draftOf(worker, tabId))?.result
				return r && r.runId !== prevRunId ? r.state : ''
			})
			.toBe('FINISHED')
	}

	try {
		const page = await context.newPage()
		await page.goto(provider.baseUrl + '/test-page')
		await page.evaluate(() => {
			const range = document.createRange()
			range.setStartBefore(document.getElementById('claim')!)
			range.setEndAfter(document.getElementById('pic')!)
			const sel = window.getSelection()!
			sel.removeAllRanges()
			sel.addRange(range)
		})
		const tabId = await h.getTabId(worker, provider.baseUrl)
		const popup = await h.openPopup(context, extensionId, tabId)
		await h.saveEndpoint(
			popup,
			h.makeEndpoint({ url: provider.baseUrl + '/v1/chat/completions', canProcessImages: true }),
		)

		// Combined page selection card shows marked text and image thumbnail together, read-only.
		await expect(popup.locator('[data-testid="popup-page-text"]')).toContainText(
			'Die Erde ist rund.',
		)
		await expect(popup.locator('[data-testid="popup-media-preview"] img')).toBeVisible()
		await expect(popup.locator('[data-testid="popup-input"]')).not.toBeVisible()

		// Proper switch element flanked by Selection and Own text labels.
		const modeSwitch = popup.locator('[data-testid="popup-mode-toggle"]')
		await expect(modeSwitch).toHaveAttribute('role', 'switch')
		await expect(modeSwitch).toHaveAttribute('aria-checked', 'false')
		await expect(popup.locator('[data-testid="popup-mode-page"]')).toHaveText('Selection')
		await expect(popup.locator('[data-testid="popup-mode-manual"]')).toHaveText('Own text')
		await modeSwitch.click()
		await expect(modeSwitch).toHaveAttribute('aria-checked', 'true')
		await expect(popup.locator('[data-testid="popup-input"]')).toBeVisible()
		await modeSwitch.click()
		await expect(modeSwitch).toHaveAttribute('aria-checked', 'false')
		await expect(popup.locator('[data-testid="popup-page-selection"]')).toBeVisible()

		// 1. Vision model receives both text and image.
		await runAndWait(popup, tabId)
		const bothContent = lastUserContent() as { type: string; text?: string }[]
		expect(Array.isArray(bothContent)).toBe(true)
		expect(bothContent.some((p) => p.type === 'image_url')).toBe(true)
		expect(
			bothContent.some((p) => p.type === 'text' && p.text?.includes('Die Erde ist rund.')),
		).toBe(true)

		// 2. Switching to own text input hides the selection and sends only manual text.
		await popup.click('[data-testid="popup-mode-manual"]')
		await expect(popup.locator('[data-testid="popup-input"]')).toBeVisible()
		await expect(popup.locator('[data-testid="popup-page-selection"]')).not.toBeVisible()
		await popup.fill('[data-testid="popup-input"]', 'Meine eigene Aussage')
		await runAndWait(popup, tabId)
		expect(lastUserContent()).toBe('Meine eigene Aussage')

		// 3. Switch back to page selection with a non-vision model: only page text is sent.
		await popup.click('[data-testid="popup-mode-page"]')
		await expect(popup.locator('[data-testid="popup-page-selection"]')).toBeVisible()
		await h.saveEndpoint(
			popup,
			h.makeEndpoint({
				id: 'e-text',
				title: 'TextOnly',
				url: provider.baseUrl + '/v1/chat/completions',
				canProcessImages: false,
			}),
		)
		await expect(popup.locator('[data-testid="popup-image-skipped"]')).toBeVisible()
		await runAndWait(popup, tabId)
		expect(lastUserContent()).toContain('Die Erde ist rund.')

		// Manual text is still preserved after switching back and forth.
		await popup.click('[data-testid="popup-mode-manual"]')
		await expect(popup.locator('[data-testid="popup-input"]')).toHaveValue('Meine eigene Aussage')
	} finally {
		await context.close()
		await provider.stop()
	}
})

test('region picking grabs the common parent on drag, the element itself on click, and Escape cancels', async () => {
	const provider = new FakeProvider()
	await provider.start()
	const { context, worker, extensionId } = await h.launchExtension()
	try {
		const page = await context.newPage()
		await page.goto(provider.baseUrl + '/test-page')
		const tabId = await h.getTabId(worker, provider.baseUrl)
		const popup = await h.openPopup(context, extensionId, tabId)

		// Neither image pick nor region pick buttons are in the popup bar; region pick runs via context menu.
		await expect(popup.locator('[data-testid="popup-imagepick-btn"]')).toHaveCount(0)
		await expect(popup.locator('[data-testid="popup-regionpick-btn"]')).toHaveCount(0)
		await h.send(popup, { type: 'startRegionPick', tabId })

		// Escape leaves pick mode and a subsequent drag does not alter the draft.
		await expect(page.locator('html.fs-content-region-picking')).toHaveCount(1)
		await page.keyboard.press('Escape')
		await expect(page.locator('html.fs-content-region-picking')).toHaveCount(0)
		const claimBox0 = (await page.locator('#claim').boundingBox())!
		await page.mouse.move(claimBox0.x + 3, claimBox0.y + 3)
		await page.mouse.down()
		await page.mouse.move(claimBox0.x + 45, claimBox0.y + 8, { steps: 3 })
		await page.mouse.up()
		await page.waitForTimeout(100)
		expect(await draftOf(worker, tabId)).toBeNull()

		// Drag from #claim to #pic -> common parent <body> captures text + image.
		await h.send(popup, { type: 'startRegionPick', tabId })
		const claimBox = (await page.locator('#claim').boundingBox())!
		const picBox = (await page.locator('#pic').boundingBox())!
		await page.mouse.move(claimBox.x + 3, claimBox.y + claimBox.height / 2)
		await page.mouse.down()
		await page.mouse.move(picBox.x + 5, picBox.y + picBox.height / 2, { steps: 5 })
		await expect(page.locator('body.fs-region-pick-common')).toHaveCount(1)
		await page.mouse.up()

		await expect
			.poll(async () => (await draftOf(worker, tabId))?.input?.text ?? null)
			.toContain('Die Erde ist rund.')
		await expect
			.poll(async () => (await draftOf(worker, tabId))?.input?.mediaIds?.length ?? 0)
			.toBe(1)
		await expect(page.locator('body.fs-region-pick-chosen')).toHaveCount(1)
		await expect(popup.locator('[data-testid="popup-page-text"]')).toContainText(
			'Die Erde ist rund.',
		)

		// Single click on the image itself captures just that image (replaces image picking).
		await h.send(popup, { type: 'startRegionPick', tabId })
		await page.click('#pic')
		await expect
			.poll(async () => {
				const draft = await draftOf(worker, tabId)
				return draft?.input?.mediaIds?.length ?? 0
			})
			.toBe(1)
		await expect.poll(async () => (await draftOf(worker, tabId))?.input?.kind ?? null).toBe('image')
		await expect.poll(async () => (await draftOf(worker, tabId))?.input?.text ?? '').toBe('')
	} finally {
		await context.close()
		await provider.stop()
	}
})

test('image picking stores a scaled image in a tab slot and a second pick becomes a PendingCapture dialog', async () => {
	const provider = new FakeProvider()
	await provider.start()
	const { context, worker, extensionId } = await h.launchExtension()
	try {
		const page = await context.newPage()
		await page.goto(provider.baseUrl + '/test-page')
		const tabId = await h.getTabId(worker, provider.baseUrl)
		const popup = await h.openPopup(context, extensionId, tabId)

		const started = (await h.send(popup, { type: 'startImagePick', tabId })) as { ok: boolean }
		expect(started.ok).toBe(true)
		await page.click('#pic')
		await expect.poll(async () => (await draftOf(worker, tabId))?.input?.kind ?? null).toBe('image')
		await expect(popup.locator('[data-testid="popup-media-preview"] img')).toBeVisible()

		await h.send(popup, { type: 'startImagePick', tabId })
		await page.click('#pic')
		await expect(popup.locator('[data-testid="pending-dialog"]')).toBeVisible()
		await popup.click('[data-testid="pending-replace"]')
		await expect(popup.locator('[data-testid="pending-dialog"]')).toHaveCount(0)
		await expect(popup.locator('[data-testid="popup-media-preview"] img')).toBeVisible()
	} finally {
		await context.close()
		await provider.stop()
	}
})

test('context image picking adds an image to context without replacing input, sends it with the check and can remove it', async () => {
	const provider = new FakeProvider()
	await provider.start()
	const { context, worker, extensionId } = await h.launchExtension()
	try {
		const page = await context.newPage()
		await page.goto(provider.baseUrl + '/test-page')
		const tabId = await h.getTabId(worker, provider.baseUrl)
		const popup = await h.openPopup(context, extensionId, tabId)
		await h.saveEndpoint(
			popup,
			h.makeEndpoint({ url: provider.baseUrl + '/v1/chat/completions', canProcessImages: true }),
		)
		await h.send(popup, {
			type: 'updateDraft',
			tabId,
			patch: { input: { kind: 'text', text: 'Die Erde ist flach', source: 'typed', edited: true } },
		})

		// Pick an image into the context.
		await popup.click('[data-testid="popup-context-details"] summary')
		await h.send(popup, { type: 'startImagePick', tabId, role: 'context' })
		await page.click('#pic')

		await expect
			.poll(async () => (await draftOf(worker, tabId))?.context?.mediaIds?.length ?? 0)
			.toBe(1)
		const draft = await draftOf(worker, tabId)
		expect(draft?.context?.enabled).toBe(true)
		expect(draft?.input?.kind).toBe('text')
		expect(draft?.input?.text).toBe('Die Erde ist flach')
		await expect(popup.locator('[data-testid="popup-context-image"] img')).toBeVisible()

		await popup.click('[data-testid="popup-check-btn"]')
		await expect
			.poll(async () => (await draftOf(worker, tabId))?.result?.state ?? '')
			.toBe('FINISHED')
		const chats = provider.requests.filter((r) => r.url === '/v1/chat/completions')
		const body = JSON.parse(chats[chats.length - 1].body) as {
			messages: { role: string; content: unknown }[]
		}
		const userContent = body.messages.filter((m) => m.role === 'user').pop()?.content as {
			type: string
			text?: string
		}[]
		expect(Array.isArray(userContent)).toBe(true)
		expect(userContent.some((p) => p.type === 'image_url')).toBe(true)
		expect(userContent.some((p) => p.type === 'text' && p.text === 'Die Erde ist flach')).toBe(true)

		// Removing the thumbnail empties the context again.
		await popup.click('[data-testid="popup-context-image-remove"]')
		await expect
			.poll(async () => (await draftOf(worker, tabId))?.context?.mediaIds?.length ?? 0)
			.toBe(0)
		expect((await draftOf(worker, tabId))?.context?.enabled).toBe(false)
	} finally {
		await context.close()
		await provider.stop()
	}
})

test('context region picking appends region text and images to context without replacing input', async () => {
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
			patch: {
				input: { kind: 'text', text: 'Meine Eingabeaussage', source: 'typed', edited: true },
			},
		})

		// Open context section and pick a single text element into the context.
		await popup.click('[data-testid="popup-context-details"] summary')
		await h.send(popup, { type: 'startRegionPick', tabId, role: 'context' })
		await page.click('#claim')
		await expect
			.poll(async () => (await draftOf(worker, tabId))?.context?.text ?? '')
			.toContain('Die Erde ist rund.')

		// Drag a larger area as context: text is appended, image lands in context mediaIds.
		await h.send(popup, { type: 'startRegionPick', tabId, role: 'context' })
		const claimBox = (await page.locator('#claim').boundingBox())!
		const picBox = (await page.locator('#pic').boundingBox())!
		await page.mouse.move(claimBox.x + 3, claimBox.y + claimBox.height / 2)
		await page.mouse.down()
		await page.mouse.move(picBox.x + 5, picBox.y + picBox.height / 2, { steps: 5 })
		await page.mouse.up()
		await expect
			.poll(async () => (await draftOf(worker, tabId))?.context?.mediaIds?.length ?? 0)
			.toBe(1)
		const draft = await draftOf(worker, tabId)
		expect(draft?.context?.enabled).toBe(true)
		expect(draft?.context?.text).toContain('Die Erde ist rund.')
		expect(draft?.input?.kind).toBe('text')
		expect(draft?.input?.text).toBe('Meine Eingabeaussage')
		await expect(popup.locator('[data-testid="popup-context"]')).toHaveValue(
			draft?.context?.text ?? '',
		)
	} finally {
		await context.close()
		await provider.stop()
	}
})

test('a new run during an active run needs confirmation, restart keeps the partial text; abort cancels', async () => {
	const provider = new FakeProvider()
	await provider.start()
	const { context, worker, extensionId } = await h.launchExtension()
	try {
		const page = await context.newPage()
		await page.goto(provider.baseUrl + '/test-page')
		const tabId = await h.getTabId(worker, provider.baseUrl)
		const popup = await h.openPopup(context, extensionId, tabId)
		const endpoint = h.makeEndpoint({ url: provider.baseUrl + '/v1/chat/completions' })
		await h.saveEndpoint(popup, endpoint)
		provider.routes.set('/v1/chat/completions', (_req, res) =>
			provider.sseSlow(
				res,
				[
					'data: {"choices":[{"delta":{"content":"Teil "}}]}\n\n',
					'data: {"choices":[{"delta":{"content":"eins"}}]}\n\n',
					'data: {"choices":[{"delta":{"content":" zwei"}}]}\n\n',
					'data: {"choices":[{"delta":{"content":" drei"}}]}\n\n',
					'data: [DONE]\n\n',
				],
				140,
			),
		)
		await h.send(popup, {
			type: 'updateDraft',
			tabId,
			patch: { input: { kind: 'text', text: 'Die Erde ist rund.', source: 'typed', edited: true } },
		})
		await popup.click('[data-testid="popup-check-btn"]')
		await expect
			.poll(async () => (await draftOf(worker, tabId))?.result?.state ?? null)
			.toBe('STREAMING')
		const firstRunId = (await draftOf(worker, tabId))?.result?.runId

		// While the run is active here, Check/Reset are hidden, Cancel sits in the status row, and inputs are disabled.
		await expect(popup.locator('[data-testid="popup-cancel-btn"]')).toBeVisible()
		await expect(popup.locator('[data-testid="popup-check-btn"]')).toHaveCount(0)
		await expect(popup.locator('[data-testid="popup-reset-btn"]')).toHaveCount(0)
		await expect(popup.locator('[data-testid="popup-regionpick-btn"]')).toHaveCount(0)
		await expect(popup.locator('[data-testid="popup-input"]')).toBeDisabled()
		await expect(popup.locator('[data-testid="popup-thinking-toggle"]')).toBeDisabled()

		// Starting a check from another tab's popup still triggers the run conflict dialog.
		const pageB = await context.newPage()
		await pageB.goto(provider.baseUrl + '/test-page?conflict=1')
		const tabB = await h.getTabId(worker, provider.baseUrl + '/test-page?conflict=1')
		await h.send(popup, {
			type: 'updateDraft',
			tabId: tabB,
			patch: { input: { kind: 'text', text: 'Aussage in Tab B', source: 'typed', edited: true } },
		})
		const popupB = await h.openPopup(context, extensionId, tabB)
		await popupB.click('[data-testid="popup-check-btn"]')
		await expect(popupB.locator('[data-testid="run-conflict-dialog"]')).toBeVisible()
		await popupB.click('[data-testid="run-conflict-cancel"]')
		await expect(popupB.locator('[data-testid="run-conflict-dialog"]')).toHaveCount(0)
		expect((await draftOf(worker, tabId))?.result?.state).toBe('STREAMING')

		await popupB.click('[data-testid="popup-check-btn"]')
		await popupB.click('[data-testid="run-conflict-restart"]')
		await expect
			.poll(async () => (await draftOf(worker, tabB))?.result?.runId ?? null)
			.not.toBeNull()
		const secondRunId = (await draftOf(worker, tabB))?.result?.runId
		expect(secondRunId).not.toBe(firstRunId)
		await expect
			.poll(async () => (await draftOf(worker, tabB))?.result?.state ?? null)
			.toBe('FINISHED')

		await popup.click('[data-testid="popup-check-btn"]')
		await expect
			.poll(async () => (await draftOf(worker, tabId))?.result?.state ?? null)
			.toBe('STREAMING')
		await popup.click('[data-testid="popup-cancel-btn"]')
		await expect
			.poll(async () => (await draftOf(worker, tabId))?.result?.state ?? null)
			.toBe('CANCELLED')
		const cancelled = await draftOf(worker, tabId)
		expect((cancelled?.result?.text ?? '').length).toBeGreaterThan(0)
	} finally {
		await context.close()
		await provider.stop()
	}
})

test('interleaved text and images from an alternating page selection keep their DOM order in the request', async () => {
	const provider = new FakeProvider()
	provider.routes.set('/alternating', (_req, res) => {
		res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
		res.end(
			'<!doctype html><html><head><title>Mixed</title></head><body><div id="mixed"><p id="t1">Erste Aussage.</p><img class="pic" src="/test-image.png?1" alt="Bild 1" width="10" height="10"><p id="t2">Zweite Aussage.</p><img class="pic" src="/test-image.png?2" alt="Bild 2" width="10" height="10"></div></body></html>',
		)
	})
	await provider.start()
	const { context, worker, extensionId } = await h.launchExtension()
	try {
		const page = await context.newPage()
		await page.goto(provider.baseUrl + '/alternating')
		await page.evaluate(() => {
			const range = document.createRange()
			range.selectNodeContents(document.getElementById('mixed')!)
			const sel = window.getSelection()!
			sel.removeAllRanges()
			sel.addRange(range)
		})
		const tabId = await h.getTabId(worker, provider.baseUrl)
		const popup = await h.openPopup(context, extensionId, tabId)
		await h.saveEndpoint(
			popup,
			h.makeEndpoint({ url: provider.baseUrl + '/v1/chat/completions', canProcessImages: true }),
		)
		await expect(popup.locator('[data-testid="popup-media-preview"] img')).toHaveCount(2)
		const displayOrder = await popup
			.locator('[data-testid="popup-selection-content"]')
			.evaluate((el) => Array.from(el.children).map((c) => (c.tagName === 'P' ? 'text' : 'img')))
		expect(displayOrder).toEqual(['text', 'img', 'text', 'img'])
		await popup.click('[data-testid="popup-check-btn"]')
		await expect
			.poll(async () => (await draftOf(worker, tabId))?.result?.state ?? '')
			.toBe('FINISHED')

		const chats = provider.requests.filter((r) => r.url === '/v1/chat/completions')
		const body = JSON.parse(chats[chats.length - 1].body) as {
			messages: {
				role: string
				content: { type: string; text?: string; image_url?: { url: string } }[]
			}[]
		}
		const content = body.messages.filter((m) => m.role === 'user').pop()!.content
		expect(content.map((p) => p.type)).toEqual(['text', 'image_url', 'text', 'image_url'])
		expect(content[0].text?.trim()).toBe('Erste Aussage.')
		expect(content[1].image_url?.url).toContain('data:image/')
		expect(content[2].text?.trim()).toBe('Zweite Aussage.')
	} finally {
		await context.close()
		await provider.stop()
	}
})

test('manual edit of a text selection never overwrites the page selection, and double click starts one run', async () => {
	const provider = new FakeProvider()
	await provider.start()
	const { context, worker, extensionId } = await h.launchExtension()
	try {
		const page = await context.newPage()
		await page.goto(provider.baseUrl + '/test-page')
		await page.evaluate(() => {
			const range = document.createRange()
			range.selectNodeContents(document.getElementById('claim')!)
			const sel = window.getSelection()!
			sel.removeAllRanges()
			sel.addRange(range)
		})
		const tabId = await h.getTabId(worker, provider.baseUrl)
		const popup = await h.openPopup(context, extensionId, tabId)
		await h.saveEndpoint(popup, h.makeEndpoint({ url: provider.baseUrl + '/v1/chat/completions' }))
		await expect(popup.locator('[data-testid="popup-page-text"]')).toContainText(
			'Die Erde ist rund.',
		)

		await popup.click('[data-testid="popup-mode-manual"]')
		await popup.fill('[data-testid="popup-input"]', 'Manuell verändert')
		await expect
			.poll(async () => (await draftOf(worker, tabId))?.manualText)
			.toBe('Manuell verändert')

		await popup.click('[data-testid="popup-mode-page"]')
		await expect(popup.locator('[data-testid="popup-page-text"]')).toContainText(
			'Die Erde ist rund.',
		)
		expect((await draftOf(worker, tabId))?.input?.text).toBe('Die Erde ist rund.')

		await popup.click('[data-testid="popup-mode-manual"]')
		await expect(popup.locator('[data-testid="popup-input"]')).toHaveValue('Manuell verändert')
		await popup.click('[data-testid="popup-mode-page"]')

		const prevCount = provider.requests.filter((r) => r.url === '/v1/chat/completions').length
		// Dispatch two clicks in the same tick to stress both popup and coordinator guards.
		await popup.locator('[data-testid="popup-check-btn"]').evaluate((btn: HTMLButtonElement) => {
			btn.click()
			btn.click()
		})
		await expect.poll(async () => (await draftOf(worker, tabId))?.result?.state).toBe('FINISHED')
		const chatCalls = provider.requests.filter((r) => r.url === '/v1/chat/completions')
		expect(chatCalls.length - prevCount).toBe(1)
		const body = JSON.parse(chatCalls[chatCalls.length - 1].body) as {
			messages: { role: string; content: unknown }[]
		}
		expect(body.messages.find((m) => m.role === 'user')?.content).toContain('Die Erde ist rund.')
	} finally {
		await context.close()
		await provider.stop()
	}
})

test('modals use native modal dialog with Escape to dismiss and show pending preview', async () => {
	const provider = new FakeProvider()
	await provider.start()
	const { context, worker, extensionId } = await h.launchExtension()
	try {
		const page = await context.newPage()
		await page.goto(provider.baseUrl + '/test-page')
		const tabId = await h.getTabId(worker, provider.baseUrl)
		const popup = await h.openPopup(context, extensionId, tabId)
		await h.saveEndpoint(popup, h.makeEndpoint({ url: provider.baseUrl + '/v1/chat/completions' }))
		// Two image picks: second pick becomes a PendingCapture -> modal ConflictDialog.
		await h.send(popup, { type: 'startImagePick', tabId })
		await page.click('#pic')
		await expect.poll(async () => (await draftOf(worker, tabId))?.input?.kind).toBe('image')
		await h.send(popup, { type: 'startImagePick', tabId })
		await page.click('#pic')
		const pendingDialog = popup.locator('[data-testid="pending-dialog"]')
		await expect(pendingDialog).toBeVisible()
		expect(await pendingDialog.evaluate((el: HTMLDialogElement) => el.matches(':modal'))).toBe(true)
		await expect(popup.locator('[data-testid="pending-preview"]')).toBeVisible()
		await popup.keyboard.press('Escape')
		await expect(pendingDialog).toHaveCount(0)
		const pendingLeft = await worker.evaluate(async () => {
			const raw = await chrome.storage.session.get('fs:pending')
			return raw['fs:pending'] ?? {}
		})
		expect(Object.keys(pendingLeft as Record<string, unknown>)).toHaveLength(0)

		await h.send(popup, {
			type: 'updateDraft',
			tabId,
			patch: { input: { kind: 'text', text: 'Bestehender Text', source: 'typed', edited: true } },
		})

		// Active run on tab A + check click in tab B popup -> modal run-conflict dialog, Escape keeps run.
		let releaseRun: () => void = () => {}
		const gate = new Promise<void>((resolve) => {
			releaseRun = resolve
		})
		provider.routes.set('/v1/chat/completions', (_req, res) => {
			res.writeHead(200, {
				'content-type': 'text/event-stream',
				'cache-control': 'no-cache',
				'access-control-allow-origin': '*',
			})
			res.write('data: {"choices":[{"delta":{"content":"Langsam"}}]}\n\n')
			void gate.then(() => {
				res.write('data: [DONE]\n\n')
				res.end()
			})
		})
		await popup.click('[data-testid="popup-check-btn"]')
		await expect
			.poll(
				async () =>
					((await draftOf(worker, tabId)) as { result?: { state: string } } | null)?.result?.state,
			)
			.toBe('STREAMING')

		const pageB = await context.newPage()
		await pageB.goto(provider.baseUrl + '/test-page?conflict=1')
		const tabB = await h.getTabId(worker, provider.baseUrl + '/test-page?conflict=1')
		await h.send(popup, {
			type: 'updateDraft',
			tabId: tabB,
			patch: { input: { kind: 'text', text: 'Aussage B', source: 'typed', edited: true } },
		})
		const popupB = await h.openPopup(context, extensionId, tabB)
		await popupB.click('[data-testid="popup-check-btn"]')
		const runDialog = popupB.locator('[data-testid="run-conflict-dialog"]')
		await expect(runDialog).toBeVisible()
		expect(await runDialog.evaluate((el: HTMLDialogElement) => el.matches(':modal'))).toBe(true)
		expect(await runDialog.getAttribute('aria-label')).not.toBe('Prüfung läuft')
		await popupB.keyboard.press('Escape')
		await expect(runDialog).toHaveCount(0)
		expect((await draftOf(worker, tabId))?.result?.state).toBe('STREAMING')
		releaseRun()
		await h.waitForRunState(worker, tabId, ['FINISHED'])
	} finally {
		await context.close()
		await provider.stop()
	}
})

test('failed image downloads during capture surface an error in the popup', async () => {
	const provider = new FakeProvider()
	await provider.start()
	const { context, worker, extensionId } = await h.launchExtension()
	try {
		provider.routes.set('/missing-img.png', (_req, res) => {
			res.writeHead(404, { 'access-control-allow-origin': '*' })
			res.end('not found')
		})
		const page = await context.newPage()
		await page.goto(provider.baseUrl + '/test-page')
		await page.evaluate(() => {
			const claim = document.getElementById('claim')!
			const img = document.createElement('img')
			img.src = '/missing-img.png'
			claim.after(img)
			const range = document.createRange()
			range.setStartBefore(claim)
			range.setEndAfter(img)
			const sel = window.getSelection()!
			sel.removeAllRanges()
			sel.addRange(range)
		})
		const tabId = await h.getTabId(worker, provider.baseUrl)
		const popup = await h.openPopup(context, extensionId, tabId)
		const res = await h.send<{ ok: boolean; failedImages?: number }>(popup, {
			type: 'applyPageSelection',
			tabId,
		})
		expect(res.ok).toBe(true)
		expect(res.failedImages).toBe(1)
		await expect(popup.locator('[data-testid="capture-error"]')).toBeVisible()
	} finally {
		await context.close()
		await provider.stop()
	}
})
