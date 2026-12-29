import { test, expect, chromium, type BrowserContext, type Worker } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { FakeProvider } from '../support/FakeProvider'

const EXT_PATH = path.resolve(process.cwd(), 'dist-chrome')

async function launch(): Promise<BrowserContext> {
	const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fs-e2e-'))
	const context = await chromium.launchPersistentContext(userDataDir, {
		headless: true,
		channel: 'chromium',
		args: ['--disable-extensions-except=' + EXT_PATH, '--load-extension=' + EXT_PATH],
	})
	const origClose = context.close.bind(context)
	context.close = async (...args) => {
		try {
			return await origClose(...args)
		} finally {
			await fs.promises.rm(userDataDir, { recursive: true, force: true }).catch(() => {})
		}
	}
	return context
}

async function getWorker(context: BrowserContext): Promise<Worker> {
	const existing = context.serviceWorkers().find((w) => w.url().includes('background.js'))
	if (existing) return existing
	return context.waitForEvent('serviceworker', { timeout: 30000 })
}

test('a run lives in the background when the popup closes and the result is shown again', async () => {
	const provider = new FakeProvider()
	await provider.start()
	const context = await launch()
	try {
		const worker = await getWorker(context)
		const extensionId = new URL(worker.url()).host
		const page = await context.newPage()
		await page.goto(provider.baseUrl + '/test-page')
		const tabId = await worker.evaluate(async (prefix: string) => {
			const tabs = await chrome.tabs.query({})
			return tabs.find((t) => (t.url ?? '').startsWith(prefix))?.id ?? null
		}, provider.baseUrl)
		expect(tabId).not.toBeNull()

		const popup = await context.newPage()
		await popup.goto('chrome-extension://' + extensionId + '/popup.html?tabId=' + tabId)
		await popup.waitForSelector('[data-testid="popup-input"]')

		const endpoint = {
			id: 'e2e-endpoint',
			title: 'Fake',
			url: provider.baseUrl + '/v1/chat/completions',
			apiKey: '',
			model: 'fake-model',
			models: null,
			modelMode: 'manual',
			canProcessImages: false,
			canProcessVideo: false,
			rolePlacement: 'system',
			apiType: 'openai',
		}
		const saved = await popup.evaluate(async (ep) => {
			return chrome.runtime.sendMessage({
				type: 'saveSettings',
				key: 'endpoints',
				value: { selectedId: ep.id, list: [ep], lastUsedId: ep.id },
			})
		}, endpoint)
		expect(saved.ok).toBe(true)

		await popup.fill('[data-testid="popup-input"]', 'Die Erde ist eine Scheibe.')
		await popup.waitForTimeout(400)
		await popup.click('[data-testid="popup-check-btn"]')
		await popup.close()

		let lastState: string | null = null
		for (let i = 0; i < 150; i++) {
			lastState = await worker.evaluate(async (id: number) => {
				const raw = await chrome.storage.session.get('fs:drafts')
				const drafts = (raw['fs:drafts'] ?? {}) as Record<string, { result?: { state?: string } }>
				return drafts[String(id)]?.result?.state ?? null
			}, tabId!)
			if (lastState === 'FINISHED' || lastState === 'ERROR' || lastState === 'CANCELLED') break
			await new Promise((resolve) => setTimeout(resolve, 200))
		}
		const detail = await worker.evaluate(async (id: number) => {
			const raw = await chrome.storage.session.get('fs:drafts')
			const drafts = (raw['fs:drafts'] ?? {}) as Record<string, { result?: unknown }>
			return drafts[String(id)]?.result ?? null
		}, tabId!)
		expect(detail).toMatchObject({ state: 'FINISHED' })

		const reopened = await context.newPage()
		await reopened.goto('chrome-extension://' + extensionId + '/popup.html?tabId=' + tabId)
		await reopened.waitForSelector('[data-testid="popup-result"]')
		await expect(reopened.locator('[data-testid="popup-result"]')).toContainText(
			'Das ist die Antwort.',
		)
		expect(provider.countRequests('/v1/chat/completions')).toBe(1)
		await reopened.close()
		await page.close()
	} finally {
		await context.close()
		await provider.stop()
	}
})
