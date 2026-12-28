import { test, expect } from '@playwright/test'
import { FakeProvider } from '../support/FakeProvider'
import * as h from './helpers'

type DraftInfo = { input?: { kind?: string; text?: string; mediaId?: string }; result?: { state?: string; runId?: string; text?: string } } | null

async function draftOf(worker: import('@playwright/test').Worker, tabId: number): Promise<DraftInfo> {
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
		await expect(popup.locator('[data-testid="popup-input"]')).toHaveValue('Die Erde ist rund.')
		await expect(popup.locator('[data-testid="popup-source-line"]')).toContainText('127.0.0.1')

		await h.send(popup, { type: 'updateDraft', tabId, patch: { input: { text: 'Eigener Text', edited: true, source: 'typed' } } })
		await expect(popup.locator('[data-testid="use-selection-btn"]')).toBeVisible()
		await expect(popup.locator('[data-testid="popup-input"]')).toHaveValue('Eigener Text')
		await popup.click('[data-testid="use-selection-btn"]')
		await expect(popup.locator('[data-testid="popup-input"]')).toHaveValue('Die Erde ist rund.')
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
		await h.send(popup, { type: 'updateDraft', tabId, patch: { input: { kind: 'text', text: 'Die Erde ist rund.', source: 'typed', edited: true } } })
		await popup.click('[data-testid="popup-check-btn"]')
		await expect.poll(async () => (await draftOf(worker, tabId))?.result?.state ?? null).toBe('STREAMING')
		const firstRunId = (await draftOf(worker, tabId))?.result?.runId

		await popup.click('[data-testid="popup-check-btn"]')
		await expect(popup.locator('[data-testid="run-conflict-dialog"]')).toBeVisible()
		await popup.click('[data-testid="run-conflict-cancel"]')
		await expect(popup.locator('[data-testid="run-conflict-dialog"]')).toHaveCount(0)
		expect((await draftOf(worker, tabId))?.result?.state).toBe('STREAMING')

		await popup.click('[data-testid="popup-check-btn"]')
		await popup.click('[data-testid="run-conflict-restart"]')
		await expect.poll(async () => (await draftOf(worker, tabId))?.result?.runId ?? null).not.toBe(firstRunId)
		await expect.poll(async () => (await draftOf(worker, tabId))?.result?.state ?? null).toBe('FINISHED')

		await popup.click('[data-testid="popup-check-btn"]')
		await expect.poll(async () => (await draftOf(worker, tabId))?.result?.state ?? null).toBe('STREAMING')
		await popup.click('[data-testid="popup-cancel-btn"]')
		await expect.poll(async () => (await draftOf(worker, tabId))?.result?.state ?? null).toBe('CANCELLED')
		const cancelled = await draftOf(worker, tabId)
		expect((cancelled?.result?.text ?? '').length).toBeGreaterThan(0)
	} finally {
		await context.close()
		await provider.stop()
	}
})
