/// <reference types="chrome" />

import type { ErrorCode } from '../model/types'

export const CONTENT_SCRIPT_FILE = 'content.js'

export interface ContentBridge {
	getTab(tabId: number): Promise<{ url?: string }>
	sendMessage(tabId: number, message: unknown): Promise<unknown>
	executeScript(tabId: number, files: string[]): Promise<unknown>
}

export function isAllowedTabUrl(url: string): boolean {
	if (!/^(https?|file):/i.test(url)) return false
	const lower = url.toLowerCase()
	if (lower.startsWith('https://chromewebstore.google.com/')) return false
	if (lower.startsWith('https://chrome.google.com/webstore')) return false
	if (lower.startsWith('https://addons.mozilla.org/')) return false
	return true
}

export const chromeContentBridge: ContentBridge = {
	getTab: (tabId) => chrome.tabs.get(tabId),
	sendMessage: (tabId, message) => chrome.tabs.sendMessage(tabId, message),
	executeScript: (tabId, files) => chrome.scripting.executeScript({ target: { tabId }, files }),
}

/**
 * Sends a message to the content script in a tab. If no content script is listening
 * (for example because the tab was open before an extension reload), content.js is
 * injected on demand and the message is retried once.
 */
export async function sendToContentScript(
	bridge: ContentBridge,
	tabId: number,
	message: unknown,
): Promise<{ ok: true; response: unknown } | { ok: false; code: ErrorCode }> {
	let tab: { url?: string }
	try {
		tab = await bridge.getTab(tabId)
	} catch {
		return { ok: false, code: 'NO_TAB' }
	}
	if (!isAllowedTabUrl(tab.url ?? '')) return { ok: false, code: 'RESTRICTED_URL' }

	try {
		const response = await bridge.sendMessage(tabId, message)
		return { ok: true, response }
	} catch {
		// Content script not present or not responding: fall through to injection.
	}

	try {
		await bridge.executeScript(tabId, [CONTENT_SCRIPT_FILE])
	} catch {
		return { ok: false, code: 'NO_CONTENT_SCRIPT' }
	}

	try {
		const response = await bridge.sendMessage(tabId, message)
		return { ok: true, response }
	} catch {
		return { ok: false, code: 'NO_CONTENT_SCRIPT' }
	}
}
