import { describe, expect, it, vi } from 'vitest'
import {
	isAllowedTabUrl,
	sendToContentScript,
	type ContentBridge,
} from '../../src/lib/capture/contentScript'

function makeBridge(overrides: Partial<ContentBridge> = {}): ContentBridge {
	return {
		getTab: vi.fn(async () => ({ url: 'https://example.com/article' })),
		sendMessage: vi.fn(async () => ({ ok: true })),
		executeScript: vi.fn(async () => []),
		...overrides,
	}
}

describe('isAllowedTabUrl', () => {
	it('allows http, https and file urls but rejects browser pages and stores', () => {
		expect(isAllowedTabUrl('https://example.com')).toBe(true)
		expect(isAllowedTabUrl('http://localhost:3000')).toBe(true)
		expect(isAllowedTabUrl('file:///tmp/page.html')).toBe(true)
		expect(isAllowedTabUrl('chrome://settings')).toBe(false)
		expect(isAllowedTabUrl('about:blank')).toBe(false)
		expect(isAllowedTabUrl('chrome-extension://abc/popup.html')).toBe(false)
		expect(isAllowedTabUrl('https://chromewebstore.google.com/detail/x')).toBe(false)
		expect(isAllowedTabUrl('https://chrome.google.com/webstore/category/extensions')).toBe(false)
		expect(isAllowedTabUrl('https://addons.mozilla.org/en-US/firefox/')).toBe(false)
	})
})

describe('sendToContentScript', () => {
	it('sends directly when the content script is already listening', async () => {
		const bridge = makeBridge()
		const result = await sendToContentScript(bridge, 5, { type: 'capture:startImagePick' })
		expect(result).toEqual({ ok: true, response: { ok: true } })
		expect(bridge.executeScript).not.toHaveBeenCalled()
	})

	it('injects content.js and retries when no listener exists', async () => {
		let listening = false
		const bridge = makeBridge({
			sendMessage: vi.fn(async () => {
				if (!listening)
					throw new Error('Could not establish connection. Receiving end does not exist.')
				return { ok: true }
			}),
			executeScript: vi.fn(async () => {
				listening = true
				return []
			}),
		})
		const result = await sendToContentScript(bridge, 5, { type: 'capture:startImagePick' })
		expect(result).toEqual({ ok: true, response: { ok: true } })
		expect(bridge.executeScript).toHaveBeenCalledWith(5, ['content.js'])
		expect(bridge.sendMessage).toHaveBeenCalledTimes(2)
	})

	it('returns NO_CONTENT_SCRIPT when injection fails', async () => {
		const bridge = makeBridge({
			sendMessage: vi.fn(async () => {
				throw new Error('Receiving end does not exist')
			}),
			executeScript: vi.fn(async () => {
				throw new Error('Cannot access contents of url')
			}),
		})
		const result = await sendToContentScript(bridge, 5, { type: 'capture:startImagePick' })
		expect(result).toEqual({ ok: false, code: 'NO_CONTENT_SCRIPT' })
	})

	it('rejects restricted urls without injecting', async () => {
		const bridge = makeBridge({
			getTab: vi.fn(async () => ({ url: 'chrome://extensions' })),
		})
		const result = await sendToContentScript(bridge, 5, { type: 'capture:startImagePick' })
		expect(result).toEqual({ ok: false, code: 'RESTRICTED_URL' })
		expect(bridge.executeScript).not.toHaveBeenCalled()
	})

	it('returns NO_TAB when the tab no longer exists', async () => {
		const bridge = makeBridge({
			getTab: vi.fn(async () => {
				throw new Error('No tab with id')
			}),
		})
		const result = await sendToContentScript(bridge, 5, { type: 'capture:startImagePick' })
		expect(result).toEqual({ ok: false, code: 'NO_TAB' })
	})
})
