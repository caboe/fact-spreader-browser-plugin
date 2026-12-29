import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { MemoryStorageArea } from '../support/MemoryStorageArea'
import { KEYS } from '../../src/lib/model/schema'
import { isAllowedBackgroundSender, type ProtocolRequest } from '../../src/lib/messages/protocol'

type MessageListener = (
	message: unknown,
	sender: Record<string, unknown>,
	sendResponse: (response: unknown) => void,
) => boolean

let messageListener: MessageListener
let localArea: MemoryStorageArea
let sessionArea: MemoryStorageArea
const origChrome = (globalThis as { chrome?: unknown }).chrome

function createChromeMock() {
	localArea = new MemoryStorageArea()
	sessionArea = new MemoryStorageArea()
	const areaMock = (store: MemoryStorageArea) => ({
		get: (keys?: string | string[] | null) => store.get(keys),
		set: (items: Record<string, unknown>) => store.set(items),
		remove: (keys: string | string[]) => store.remove(keys),
		setAccessLevel: vi.fn(async () => {}),
	})
	const tabsGet = vi.fn(async (tabId: number) => ({ id: tabId, url: 'https://example.com/page' }))
	return {
		mock: {
			storage: {
				local: areaMock(localArea),
				session: areaMock(sessionArea),
				onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
			},
			runtime: {
				id: 'test-ext-id',
				onMessage: {
					addListener: (fn: MessageListener) => {
						messageListener = fn
					},
				},
				onInstalled: { addListener: vi.fn() },
				getURL: (p: string) => 'chrome-extension://test-ext-id/' + p,
				getManifest: () => ({ version: '6.0.0' }),
				sendMessage: vi.fn(),
			},
			i18n: { getUILanguage: () => 'en' },
			contextMenus: {
				removeAll: (cb?: () => void) => cb?.(),
				create: vi.fn(),
				onClicked: { addListener: vi.fn() },
			},
			action: {
				setBadgeText: vi.fn(async () => {}),
				openPopup: vi.fn(async () => {}),
			},
			tabs: {
				query: vi.fn(async () => []),
				get: tabsGet,
				sendMessage: vi.fn(async () => ({ ok: true, text: '', imageSrcs: [] })),
				onRemoved: { addListener: vi.fn() },
				onReplaced: { addListener: vi.fn() },
			},
			scripting: { executeScript: vi.fn(async () => []) },
		},
		tabsGet,
	}
}

function dispatch(message: unknown, sender: Record<string, unknown>): Promise<unknown> {
	return new Promise((resolve, reject) => {
		const timeout = setTimeout(() => reject(new Error('sendResponse timed out')), 3000)
		const returned = messageListener(message, sender, (res) => {
			clearTimeout(timeout)
			resolve(res)
		})
		if (!returned) {
			clearTimeout(timeout)
			resolve(undefined)
		}
	})
}

const extPage = {
	id: 'test-ext-id',
	url: 'chrome-extension://test-ext-id/popup.html',
	origin: 'chrome-extension://test-ext-id',
	frameId: 0,
	tab: { id: 3 },
}
const contentScript = {
	id: 'test-ext-id',
	url: 'https://example.com/page',
	tab: { id: 7, url: 'https://example.com/page' },
}

describe('protocol sender whitelist', () => {
	const origin = 'chrome-extension://test-ext-id/'
	it('rejects UI requests from content scripts and cross-origin pages', () => {
		expect(
			isAllowedBackgroundSender(
				{ type: 'getSnapshot', tabId: 5 },
				contentScript,
				'test-ext-id',
				origin,
			),
		).toBe(false)
		expect(
			isAllowedBackgroundSender(
				{ type: 'getSnapshot', tabId: 5 },
				{
					id: 'test-ext-id',
					url: 'https://evil.example/chrome-extension://test-ext-id/popup.html',
				},
				'test-ext-id',
				origin,
			),
		).toBe(false)
		expect(
			isAllowedBackgroundSender(
				{ type: 'getSnapshot', tabId: 5 },
				{ id: 'other-ext', url: 'chrome-extension://test-ext-id/popup.html' },
				'test-ext-id',
				origin,
			),
		).toBe(false)
	})

	it('distinguishes extension tabs (which have sender.tab) from content scripts in web pages', () => {
		expect(
			isAllowedBackgroundSender({ type: 'startRun', tabId: 5 }, extPage, 'test-ext-id', origin),
		).toBe(true)
		expect(
			isAllowedBackgroundSender(
				{ type: 'saveSettings', key: 'endpoints', value: {} },
				{ ...extPage, frameId: 2 },
				'test-ext-id',
				origin,
			),
		).toBe(false)
		expect(
			isAllowedBackgroundSender(
				{ type: 'saveSettings', key: 'endpoints', value: {} },
				contentScript,
				'test-ext-id',
				origin,
			),
		).toBe(false)
	})

	it('allows capture reports from tabs and UI requests from extension pages', () => {
		expect(
			isAllowedBackgroundSender(
				{ type: 'capture:regionPicked', segments: [] } as ProtocolRequest,
				contentScript,
				'test-ext-id',
				origin,
			),
		).toBe(true)
		expect(
			isAllowedBackgroundSender({ type: 'startRun', tabId: 5 }, extPage, 'test-ext-id', origin),
		).toBe(true)
	})
})

describe('background message router (mocked chrome)', () => {
	beforeAll(async () => {
		const { mock, tabsGet } = createChromeMock()
		;(globalThis as Record<string, unknown>).chrome = mock
		void tabsGet
		await import('../../src/background')
		// Ensure router listener captured and startup settled.
		expect(typeof messageListener).toBe('function')
		await new Promise((r) => setTimeout(r, 30))
	})

	afterAll(() => {
		;(globalThis as Record<string, unknown>).chrome = origChrome
	})

	it('blocks content-script UI requests without touching settings or storage', async () => {
		const res = await dispatch(
			{
				type: 'saveSettings',
				key: 'endpoints',
				value: { selectedId: null, lastUsedId: null, list: [] },
			},
			contentScript,
		)
		expect(res).toMatchObject({ ok: false, code: 'UNSUPPORTED' })

		const snap = await dispatch({ type: 'getSnapshot', tabId: 999 }, contentScript)
		expect(snap).toMatchObject({ ok: false, code: 'UNSUPPORTED' })

		const ctxCapture = await dispatch(
			{ type: 'capture:regionPicked', text: 'hack', segments: [{ type: 'text', text: 'hack' }] },
			extPage, // extension page may not spoof a content-script capture
		)
		expect(ctxCapture).toMatchObject({ ok: false, code: 'UNSUPPORTED' })
	})

	it('accepts capture results from content scripts and keys them by sender.tab.id', async () => {
		const res = await dispatch(
			{
				type: 'capture:regionPicked',
				text: 'Aus dem Frame',
				segments: [{ type: 'text', text: 'Aus dem Frame' }],
				role: 'input',
			},
			{ ...contentScript, tab: { id: 42, url: 'https://example.com/frame' }, frameId: 3 },
		)
		expect((res as { ok: boolean }).ok).toBe(true)
		const drafts = (sessionArea.data[KEYS.drafts] ?? {}) as Record<
			string,
			{ input?: { text?: string } }
		>
		expect(drafts['42']?.input?.text).toBe('Aus dem Frame')
		expect(drafts['7']).toBeUndefined()
	})

	it('serves getSnapshot for tabId 0 from extension pages without querying chrome.tabs.get(0)', async () => {
		const mock = (globalThis as unknown as { chrome: { tabs: { get: unknown } } }).chrome
		const tabsGet = mock.tabs.get as unknown as ReturnType<typeof vi.fn>
		tabsGet.mockClear()
		const res = await dispatch({ type: 'getSnapshot', tabId: 0 }, extPage)
		expect((res as { ok: boolean }).ok).toBe(true)
		expect(tabsGet).not.toHaveBeenCalledWith(0)
	})
})
