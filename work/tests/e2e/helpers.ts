import { chromium, type BrowserContext, type Page, type Worker } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Endpoint, FsDefaults, FsRagEndpoints } from '../../src/lib/model/types'
import { defaultDefaults } from '../../src/lib/model/schema'

export const EXT_PATH = path.resolve(process.cwd(), 'dist-chrome')

export interface Launched {
	context: BrowserContext
	worker: Worker
	extensionId: string
}

export async function launchExtension(): Promise<Launched> {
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
	let worker = context.serviceWorkers().find((w) => w.url().includes('background.js'))
	if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 30000 })
	const extensionId = new URL(worker.url()).host
	return { context, worker, extensionId }
}

export async function getTabId(worker: Worker, prefix: string): Promise<number> {
	const id = await worker.evaluate(async (needle: string) => {
		const tabs = await chrome.tabs.query({})
		return tabs.find((t) => (t.url ?? '').startsWith(needle))?.id ?? null
	}, prefix)
	if (id === null) throw new Error('tab not found for ' + prefix)
	return id
}

export async function openPopup(
	context: BrowserContext,
	extensionId: string,
	tabId: number,
): Promise<Page> {
	const page = await context.newPage()
	await page.goto('chrome-extension://' + extensionId + '/popup.html?tabId=' + tabId)
	await page.waitForSelector('[data-testid="popup-options-btn"]')
	return page
}

export function makeEndpoint(over: Partial<Endpoint> & { url: string }): Endpoint {
	return {
		id: 'e1',
		title: 'Fake',
		apiKey: '',
		model: 'fake-model',
		models: null,
		modelMode: 'manual',
		canProcessImages: false,
		canProcessVideo: false,
		rolePlacement: 'system',
		apiType: 'openai',
		...over,
	}
}

export async function send<T = Record<string, unknown>>(page: Page, message: unknown): Promise<T> {
	return page.evaluate((m) => chrome.runtime.sendMessage(m), message) as Promise<T>
}

export async function saveEndpoint(page: Page, endpoint: Endpoint): Promise<void> {
	const result = await send(page, {
		type: 'saveSettings',
		key: 'endpoints',
		value: { selectedId: endpoint.id, list: [endpoint], lastUsedId: endpoint.id },
	})
	if (!(result as { ok: boolean }).ok)
		throw new Error('saving endpoint failed: ' + JSON.stringify(result))
}

export async function saveDefaults(page: Page, patch: Partial<FsDefaults>): Promise<void> {
	const snapshot = (await send(page, { type: 'getSnapshot', tabId: 0 })) as {
		settings?: { defaults: FsDefaults }
	}
	const base = snapshot.settings?.defaults ?? defaultDefaults()
	const result = await send(page, {
		type: 'saveSettings',
		key: 'defaults',
		value: { ...base, ...patch },
	})
	if (!(result as { ok: boolean }).ok)
		throw new Error('saving defaults failed: ' + JSON.stringify(result))
}

export async function saveRag(page: Page, value: FsRagEndpoints): Promise<void> {
	const result = await send(page, { type: 'saveSettings', key: 'ragEndpoints', value })
	if (!(result as { ok: boolean }).ok)
		throw new Error('saving rag failed: ' + JSON.stringify(result))
}

export async function readDraft(worker: Worker, tabId: number): Promise<unknown> {
	return worker.evaluate(async (id: number) => {
		const raw = await chrome.storage.session.get('fs:drafts')
		const drafts = (raw['fs:drafts'] ?? {}) as Record<string, unknown>
		return drafts[String(id)] ?? null
	}, tabId)
}

export async function waitForRunState(
	worker: Worker,
	tabId: number,
	wanted: string[],
	tries = 200,
): Promise<{ state: string | null; result: unknown }> {
	let state: string | null = null
	let result: unknown = null
	for (let i = 0; i < tries; i++) {
		result = await worker.evaluate(async (id: number) => {
			const raw = await chrome.storage.session.get('fs:drafts')
			const drafts = (raw['fs:drafts'] ?? {}) as Record<string, { result?: { state?: string } }>
			return drafts[String(id)]?.result ?? null
		}, tabId)
		state = (result as { state?: string } | null)?.state ?? null
		if (state && wanted.includes(state)) break
		await new Promise((resolve) => setTimeout(resolve, 100))
	}
	return { state, result }
}
