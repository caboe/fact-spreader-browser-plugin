/// <reference types="chrome" />

import { Coordinator } from './lib/run/coordinator'
import { SessionStore } from './lib/storage/session'
import {
	chromeLocalArea,
	chromeSessionArea,
	readSettings,
	writeSettingsKey,
} from './lib/storage/local'
import { migrate } from './lib/model/migrate'
import type { ApiError, InputPart, PageSelectionSegment, Snapshot } from './lib/model/types'
import {
	isAllowedBackgroundSender,
	isProtocolRequest,
	type ProtocolRequest,
} from './lib/messages/protocol'
import { deleteMedia, deleteMediaForTab, getMedia, putMedia } from './lib/storage/media'
import { KEYS, isUiLanguage, newId } from './lib/model/schema'
import { fetchModelList, findEndpointDraft, testEndpoint } from './lib/run/providers/models'
import { findRagDraft, testRagEndpoint } from './lib/run/rag'
import { IMAGE_SOURCE_MAX_BYTES } from './lib/capture/video'
import { imageDownloadFailureCode, isFirefoxUserAgent } from './lib/capture/imageFetch'
import { initLocaleSync, resolveUiLocale, translate } from './lib/ui/i18n'
import {
	chromeContentBridge,
	isAllowedTabUrl,
	sendToContentScript,
} from './lib/capture/contentScript'

let menuLocale = resolveUiLocale('auto', chrome.i18n.getUILanguage())
const localArea = chromeLocalArea()
const session = new SessionStore(chromeSessionArea())

/** Tabs that should show a visible '!' badge until the popup is opened for them. */
const badgeAlerts = new Set<number>()

let badgeTimer: ReturnType<typeof setTimeout> | null = null
let isReady = false

function scheduleBadges(): void {
	if (!isReady) return
	if (badgeTimer) clearTimeout(badgeTimer)
	badgeTimer = setTimeout(() => {
		void syncBadges()
	}, 150)
}

async function syncBadges(): Promise<void> {
	try {
		const tabs = await chrome.tabs.query({})
		const active = session.state.activeRun
		for (const tab of tabs) {
			if (tab.id === undefined) continue
			const pending = session.getPending(tab.id).length > 0
			const draft = session.getDraft(tab.id)
			const unseen = Boolean(draft?.result && !draft.result.seen)
			let text = ''
			if (active?.tabId === tab.id && isRunStateActive(active.state)) text = '…'
			else if (badgeAlerts.has(tab.id)) text = '!'
			else if (unseen) text = '…'
			else if (pending) text = '1'
			try {
				await chrome.action.setBadgeText({ tabId: tab.id, text })
			} catch {
				// tab might be gone
			}
		}
	} catch {
		// badges are best effort
	}
}

function isRunStateActive(state: string): boolean {
	return (
		state === 'LOADING' || state === 'FETCHING_RAG' || state === 'THINKING' || state === 'STREAMING'
	)
}

const coordinator = new Coordinator(
	{
		local: localArea,
		session,
		getMedia: async (id) => {
			const record = await getMedia(id)
			if (!record) return null
			return { dataUrl: record.dataUrl, mimeType: record.mimeType }
		},
		deleteMedia: async (id) => {
			await deleteMedia(id)
		},
		onChange: () => scheduleBadges(),
	},
	{
		getTab: async (tabId) => {
			try {
				const tab = await chrome.tabs.get(tabId)
				return { url: tab.url ?? '', title: tab.title ?? '' }
			} catch {
				return null
			}
		},
	},
)

const ready = (async () => {
	try {
		await chrome.storage.local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' })
	} catch {
		// setAccessLevel not supported (e.g. older Firefox): local storage stays browser-managed
	}
	await initLocaleSync()
	try {
		await migrate({ get: (keys) => localArea.get(keys), set: (items) => localArea.set(items) })
	} catch (error) {
		console.error('Migration failed', error)
	}
	await syncContextMenuLanguage()
	await coordinator.init()
	isReady = true
	await syncBadges()
})().catch((error) => console.error('Startup failed', error))

async function syncContextMenuLanguage(): Promise<void> {
	try {
		const raw = await localArea.get([KEYS.ui])
		const ui = raw[KEYS.ui] as { language?: unknown } | undefined
		menuLocale = resolveUiLocale(isUiLanguage(ui?.language) ? ui.language : 'auto')
		updateContextMenus()
	} catch (error) {
		console.error('Could not sync context menu language', error)
	}
}

chrome.storage.onChanged.addListener((changes, areaName) => {
	if (areaName === 'local' && changes[KEYS.ui]) void syncContextMenuLanguage()
})

function updateContextMenus(): void {
	chrome.contextMenus.removeAll(() => {
		chrome.contextMenus.create({
			id: 'select-content',
			title: `🎯 ${translate(menuLocale, 'contextMenu.selectContent')}`,
			contexts: ['all'],
		})
		chrome.contextMenus.create({
			id: 'select-context',
			title: `📌 ${translate(menuLocale, 'contextMenu.selectContext')}`,
			contexts: ['all'],
		})
	})
}

chrome.runtime.onInstalled.addListener((details) => {
	updateContextMenus()
	if (details.reason === 'install') {
		void chrome.tabs.create({ url: chrome.runtime.getURL('options.html#intro') })
	}
})

try {
	updateContextMenus()
} catch (error) {
	console.error('Could not register context menus', error)
}

/** Tracks whether an in-page image pick targets the main input or the context. */
const imagePickRoles = new Map<number, 'input' | 'context'>()
/** Tracks whether an in-page region pick targets the main input or the context. */
const regionPickRoles = new Map<number, 'input' | 'context'>()
/**
 * Page selections that should not be offered in the popup because content was just
 * picked explicitly on the page. Entries are keyed by tab and replaced when the
 * page selection changes.
 */
const suppressedSelectionSigs = new Map<number, string>()

function selectionSignature(text: string, imageSrcs: string[]): string {
	return `${text.trim()}\n${imageSrcs.join(',')}`
}

/** Records the current page selection so it is not offered as an extra takeover prompt. */
async function suppressCurrentPageSelection(tabId: number, frameId?: number): Promise<void> {
	const result = await sendToContentScript(
		chromeContentBridge,
		tabId,
		{ type: 'capture:getSelection' },
		frameId,
	)
	if (!result.ok) return
	const response = result.response as
		| { ok?: boolean; text?: string; imageSrcs?: string[] }
		| undefined
	if (!response?.ok) return
	const text = typeof response.text === 'string' ? response.text : ''
	const imageSrcs = Array.isArray(response.imageSrcs)
		? response.imageSrcs.filter((s): s is string => typeof s === 'string').slice(0, 4)
		: []
	if (!text.trim() && imageSrcs.length === 0) {
		suppressedSelectionSigs.delete(tabId)
		return
	}
	suppressedSelectionSigs.set(tabId, selectionSignature(text, imageSrcs))
}

chrome.tabs.onRemoved.addListener((tabId) => {
	imagePickRoles.delete(tabId)
	regionPickRoles.delete(tabId)
	suppressedSelectionSigs.delete(tabId)
	badgeAlerts.delete(tabId)
	void (async () => {
		// SessionStore mirror must be loaded before clearing this tab's draft/pending.
		await ready
		await coordinator.handleTabRemoved(tabId)
	})().catch(() => {})
	void deleteMediaForTab(tabId).catch(() => {})
})

chrome.tabs.onReplaced.addListener((addedTabId, removedTabId) => {
	void (async () => {
		await ready
		await coordinator.handleTabReplaced(removedTabId, addedTabId)
	})().catch(() => {})
})

async function captureFor(tabId: number): Promise<Snapshot['capture']> {
	try {
		const tab = await chrome.tabs.get(tabId)
		const url = tab.url ?? ''
		if (!isAllowedTabUrl(url)) return { selection: null, canPrefill: false, canPick: false }
		let selection: Snapshot['capture']['selection'] = null
		const result = await sendToContentScript(chromeContentBridge, tabId, {
			type: 'capture:getSelection',
		})
		if (!result.ok) return { selection: null, canPrefill: false, canPick: false }
		const response = result.response as
			| {
					ok?: boolean
					text?: string
					imageSrcs?: string[]
					segments?: PageSelectionSegment[]
					url?: string
					title?: string
			  }
			| undefined
		const imageSrcs = Array.isArray(response?.imageSrcs)
			? response!.imageSrcs.filter((s): s is string => typeof s === 'string').slice(0, 4)
			: []
		const segments = Array.isArray(response?.segments) ? response.segments : undefined
		if (
			response?.ok &&
			((typeof response.text === 'string' && response.text.trim()) || imageSrcs.length)
		) {
			selection = {
				text: typeof response.text === 'string' ? response.text : '',
				imageSrcs,
				segments,
				url: response.url ?? url,
				title: response.title ?? tab.title ?? '',
			}
			if (
				suppressedSelectionSigs.get(tabId) ===
				selectionSignature(selection.text, selection.imageSrcs ?? [])
			) {
				selection = null
			}
		}
		return { selection, canPrefill: true, canPick: true }
	} catch {
		return { selection: null, canPrefill: false, canPick: false }
	}
}

function imageSrcsFromSegments(segments: PageSelectionSegment[]): string[] {
	return segments.filter((s) => s.type === 'image').map((s) => (s as { src: string }).src)
}

const REGION_PICK_STORAGE_KEY = 'fs:regionPickRoles'
const IMAGE_PICK_STORAGE_KEY = 'fs:imagePickRoles'
const CAPTURE_ERRORS_STORAGE_KEY = 'fs:captureErrors'

async function savePickRole(
	storageKey: string,
	tabId: number,
	role: 'input' | 'context' | null,
): Promise<void> {
	try {
		const raw = await chrome.storage.session.get(storageKey)
		const map = { ...((raw[storageKey] as Record<string, string> | undefined) ?? {}) }
		if (role) map[String(tabId)] = role
		else delete map[String(tabId)]
		await chrome.storage.session.set({ [storageKey]: map })
	} catch {
		// In-memory map still covers non-suspended workers.
	}
}

async function takeSavedPickRole(
	storageKey: string,
	tabId: number,
): Promise<'input' | 'context' | undefined> {
	try {
		const raw = await chrome.storage.session.get(storageKey)
		const map = { ...((raw[storageKey] as Record<string, string> | undefined) ?? {}) }
		const value = map[String(tabId)]
		delete map[String(tabId)]
		await chrome.storage.session.set({ [storageKey]: map })
		return value === 'context' ? 'context' : value === 'input' ? 'input' : undefined
	} catch {
		return undefined
	}
}

async function imageUnavailableError(): Promise<ApiError> {
	const firefox = isFirefoxUserAgent(navigator.userAgent)
	let granted = true
	if (firefox) {
		try {
			if (chrome.permissions?.contains) {
				granted = await chrome.permissions.contains({ origins: ['<all_urls>'] })
			}
		} catch {
			granted = true
		}
	}
	return { ok: false, code: imageDownloadFailureCode(granted, firefox) }
}

async function setCaptureError(tabId: number, code: string | null): Promise<void> {
	try {
		const resolvedCode = code === 'IMAGE_UNAVAILABLE' ? (await imageUnavailableError()).code : code
		const raw = await chrome.storage.session.get(CAPTURE_ERRORS_STORAGE_KEY)
		const map = {
			...((raw[CAPTURE_ERRORS_STORAGE_KEY] as Record<string, string> | undefined) ?? {}),
		}
		if (resolvedCode) map[String(tabId)] = resolvedCode
		else delete map[String(tabId)]
		await chrome.storage.session.set({ [CAPTURE_ERRORS_STORAGE_KEY]: map })
	} catch {
		// best effort
	}
}

async function getCaptureError(tabId: number): Promise<string | null> {
	try {
		const raw = await chrome.storage.session.get(CAPTURE_ERRORS_STORAGE_KEY)
		const map = (raw[CAPTURE_ERRORS_STORAGE_KEY] as Record<string, string> | undefined) ?? {}
		return map[String(tabId)] ?? null
	} catch {
		return null
	}
}

function flagTabBadge(tabId: number): void {
	badgeAlerts.add(tabId)
	void chrome.action.setBadgeText({ tabId, text: '!' }).catch(() => {})
}

async function openPopupOrBadge(tabId: number, forceBadge = false): Promise<void> {
	let opened = false
	try {
		if (typeof chrome.action.openPopup === 'function') {
			await chrome.action.openPopup()
			opened = true
		}
	} catch {
		opened = false
	}
	if (!opened || forceBadge) flagTabBadge(tabId)
}

async function applySegmentsToDraft(
	tabId: number,
	text: string,
	segments: PageSelectionSegment[],
	rawImageSrcs: unknown[],
	url: string,
): Promise<
	{ ok: true; draft: ReturnType<typeof session.getDraft>; failedImages: number } | ApiError
> {
	const rawSrcs = rawImageSrcs
		.filter((s, i, arr): s is string => typeof s === 'string' && arr.indexOf(s) === i)
		.slice(0, 4)
	if (!text.trim() && rawSrcs.length === 0) {
		return { ok: true, draft: session.getDraft(tabId), failedImages: 0 }
	}
	if (session.state.activeRun?.tabId === tabId) {
		return { ok: false, code: 'RUN_ACTIVE' } satisfies ApiError
	}
	// Download images in parallel; keep original order for successful media ids.
	const downloaded = await Promise.all(
		rawSrcs.map(async (src) => {
			const scaled = await fetchScaledDataUrl(src)
			if (!scaled.ok) return null
			const mediaId = newId()
			await putMedia({
				id: mediaId,
				tabId,
				kind: 'image',
				mimeType: 'image/jpeg',
				dataUrl: scaled.dataUrl,
				createdAt: Date.now(),
			})
			return { src, mediaId }
		}),
	)
	const mediaIds: string[] = []
	const srcToMediaId = new Map<string, string>()
	let failedImages = 0
	for (let i = 0; i < downloaded.length; i++) {
		const item = downloaded[i]
		if (!item) failedImages++
		else {
			mediaIds.push(item.mediaId)
			srcToMediaId.set(item.src, item.mediaId)
		}
	}
	if (!text.trim() && mediaIds.length === 0) {
		await setCaptureError(tabId, 'IMAGE_UNAVAILABLE')
		return { ok: false, code: 'IMAGE_UNAVAILABLE' } satisfies ApiError
	}
	await setCaptureError(tabId, failedImages > 0 ? 'IMAGE_UNAVAILABLE' : null)
	const parts = buildInputParts(segments, srcToMediaId)
	const applied = await coordinator.pageSelectionFromContent(
		tabId,
		text,
		url,
		mediaIds.length > 0
			? { mediaIds, mimeType: 'image/jpeg', parts: parts.length ? parts : undefined }
			: undefined,
	)
	if (!applied.ok) {
		await Promise.all(mediaIds.map((id) => deleteMedia(id).catch(() => {})))
		return applied
	}
	return { ...applied, failedImages }
}

/** Stores images from a picked region and appends them and the region text to the context. */
async function applyRegionToContext(
	tabId: number,
	text: string,
	segments: PageSelectionSegment[],
): Promise<
	{ ok: true; draft: ReturnType<typeof session.getDraft>; failedImages: number } | ApiError
> {
	const rawSrcs = imageSrcsFromSegments(segments)
		.filter((s, i, arr) => arr.indexOf(s) === i)
		.slice(0, 4)
	const downloaded = await Promise.all(
		rawSrcs.map(async (src) => {
			const scaled = await fetchScaledDataUrl(src)
			if (!scaled.ok) return null
			const mediaId = newId()
			await putMedia({
				id: mediaId,
				tabId,
				kind: 'image',
				mimeType: 'image/jpeg',
				dataUrl: scaled.dataUrl,
				createdAt: Date.now(),
			})
			return mediaId
		}),
	)
	const mediaIds = downloaded.filter((id): id is string => id !== null)
	const failedImages = rawSrcs.length - mediaIds.length
	if (!text.trim() && rawSrcs.length > 0 && mediaIds.length === 0) {
		await setCaptureError(tabId, 'IMAGE_UNAVAILABLE')
		return { ok: false, code: 'IMAGE_UNAVAILABLE' } satisfies ApiError
	}
	const applied = await coordinator.addContextRegion(tabId, text, mediaIds)
	await setCaptureError(tabId, failedImages > 0 ? 'IMAGE_UNAVAILABLE' : null)
	if (!applied.ok) return applied
	return { ...applied, failedImages }
}

function buildInputParts(
	segments: PageSelectionSegment[],
	srcToMediaId: Map<string, string>,
): InputPart[] {
	const parts: InputPart[] = []
	const usedMediaIds = new Set<string>()
	for (const seg of segments) {
		if (!seg || (seg.type !== 'text' && seg.type !== 'image')) continue
		if (seg.type === 'text') {
			const trimmed = seg.text.replace(/\s+/g, ' ').trim()
			if (!trimmed) continue
			const last = parts[parts.length - 1]
			if (last && last.type === 'text') last.text += ' ' + trimmed
			else parts.push({ type: 'text', text: trimmed })
		} else {
			const mediaId = srcToMediaId.get(seg.src)
			if (mediaId && !usedMediaIds.has(mediaId)) {
				usedMediaIds.add(mediaId)
				parts.push({ type: 'image', mediaId })
			}
		}
	}
	// Ensure every downloaded image is represented in ordered parts.
	for (const mediaId of srcToMediaId.values()) {
		if (!usedMediaIds.has(mediaId)) parts.push({ type: 'image', mediaId })
	}
	return parts
}

function toMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error)
}

function dataUrlFromBlob(blob: Blob): Promise<string> {
	return blob.arrayBuffer().then((buffer) => {
		const bytes = new Uint8Array(buffer)
		let binary = ''
		const chunk = 0x8000
		for (let i = 0; i < bytes.length; i += chunk) {
			binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
		}
		return 'data:' + (blob.type || 'application/octet-stream') + ';base64,' + btoa(binary)
	})
}

async function scaleImageBlob(blob: Blob): Promise<Blob> {
	const bitmap = await createImageBitmap(blob)
	const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
	const width = Math.max(1, Math.round(bitmap.width * scale))
	const height = Math.max(1, Math.round(bitmap.height * scale))
	const canvas = new OffscreenCanvas(width, height)
	const context = canvas.getContext('2d')
	if (!context) throw new Error('no 2d context')
	context.fillStyle = '#ffffff'
	context.fillRect(0, 0, width, height)
	context.drawImage(bitmap, 0, 0, width, height)
	bitmap.close?.()
	return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 })
}

async function fetchScaledDataUrl(
	srcUrl: string,
): Promise<{ ok: true; dataUrl: string } | ApiError> {
	if (!/^https?:/.test(srcUrl)) return { ok: false, code: 'IMAGE_UNAVAILABLE' }
	try {
		const response = await fetch(srcUrl, {
			credentials: 'omit',
			cache: 'no-store',
			redirect: 'error',
		})
		if (!response.ok) return imageUnavailableError()
		const length = Number(response.headers.get('content-length') ?? '0')
		if (length > IMAGE_SOURCE_MAX_BYTES) return { ok: false, code: 'IMAGE_TOO_LARGE' }
		const blob = await response.blob()
		if (blob.size > IMAGE_SOURCE_MAX_BYTES) return { ok: false, code: 'IMAGE_TOO_LARGE' }
		const dataUrl = await dataUrlFromBlob(await scaleImageBlob(blob))
		return { ok: true, dataUrl }
	} catch {
		return imageUnavailableError()
	}
}

async function loadImageCapture(
	tabId: number,
	srcUrl: string,
	sourceUrl: string,
	providedDataUrl?: string,
	role: 'input' | 'context' = 'input',
): Promise<{ ok: true } | ApiError> {
	if (!providedDataUrl) {
		const scaled = await fetchScaledDataUrl(srcUrl)
		if (!scaled.ok) return scaled
		providedDataUrl = scaled.dataUrl
	}
	const mediaId = newId()
	await putMedia({
		id: mediaId,
		tabId,
		kind: 'image',
		mimeType: 'image/jpeg',
		dataUrl: providedDataUrl,
		createdAt: Date.now(),
	})
	if (role === 'context') {
		await coordinator.addContextImage(tabId, mediaId)
		return { ok: true }
	}
	await coordinator.applyCapture(tabId, {
		kind: 'image',
		mediaId,
		mimeType: 'image/jpeg',
		sourceUrl,
		source: 'imagePick',
	})
	return { ok: true }
}

async function handleContextMenu(
	info: chrome.contextMenus.OnClickData,
	tab?: chrome.tabs.Tab,
): Promise<void> {
	if (tab?.id === undefined) return
	if (info.menuItemId !== 'select-content' && info.menuItemId !== 'select-context') return
	const tabId = tab.id
	const role = info.menuItemId === 'select-context' ? 'context' : 'input'
	regionPickRoles.set(tabId, role)
	await savePickRole(REGION_PICK_STORAGE_KEY, tabId, role)
	const frameId = info.frameId && info.frameId > 0 ? info.frameId : undefined
	const started = await sendToContent(tabId, { type: 'capture:startRegionPick', role }, frameId)
	if (!started.ok) {
		regionPickRoles.delete(tabId)
		await savePickRole(REGION_PICK_STORAGE_KEY, tabId, null)
	}
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
	void (async () => {
		try {
			await ready
			await handleContextMenu(info, tab)
		} catch (error) {
			console.error('Context menu action failed:', toMessage(error))
		}
	})()
})

async function sendToContent(
	tabId: number,
	message: unknown,
	frameId?: number,
): Promise<{ ok: true } | ApiError> {
	const result = await sendToContentScript(chromeContentBridge, tabId, message, frameId)
	if (!result.ok) return { ok: false, code: result.code }
	return { ok: true }
}

async function handle(
	request: ProtocolRequest,
	sender: chrome.runtime.MessageSender,
): Promise<unknown> {
	switch (request.type) {
		case 'getSnapshot': {
			const capture =
				request.tabId > 0
					? await captureFor(request.tabId)
					: { selection: null, canPrefill: false, canPick: false }
			if (request.tabId > 0 && badgeAlerts.delete(request.tabId)) scheduleBadges()
			return {
				ok: true,
				...(await coordinator.getSnapshot(request.tabId, capture)),
				captureError: await getCaptureError(request.tabId),
			}
		}
		case 'startRun':
			return coordinator.startRun(request.tabId)
		case 'cancelRun':
			return coordinator.cancelRun(request.runId)
		case 'resetDraft':
			suppressedSelectionSigs.delete(request.tabId)
			await setCaptureError(request.tabId, null)
			return coordinator.resetDraft(request.tabId)
		case 'setResultSeen': {
			const response = await coordinator.setResultSeen(request.tabId, request.runId)
			if (response.ok) scheduleBadges()
			return response
		}
		case 'saveSettings':
			return coordinator.saveSettings(request.key, request.value)
		case 'updateDraft':
			return coordinator.updateDraft(request.tabId, request.patch)
		case 'resolvePending':
			return coordinator.resolvePending(request.tabId, request.pendingId, request.decision)
		case 'applyPageSelection': {
			let tab: chrome.tabs.Tab
			try {
				tab = await chrome.tabs.get(request.tabId)
			} catch {
				return { ok: false, code: 'NO_TAB' } satisfies ApiError
			}
			const url = tab.url ?? ''
			if (!isAllowedTabUrl(url)) return { ok: false, code: 'RESTRICTED_URL' } satisfies ApiError
			const result = await sendToContentScript(chromeContentBridge, request.tabId, {
				type: 'capture:getSelection',
			})
			if (!result.ok) return { ok: false, code: result.code } satisfies ApiError
			const response = result.response as
				| {
						ok?: boolean
						text?: string
						imageSrcs?: string[]
						segments?: PageSelectionSegment[]
						url?: string
						title?: string
				  }
				| undefined
			if (!response?.ok) return { ok: false, code: 'NO_CONTENT_SCRIPT' } satisfies ApiError
			const text = typeof response.text === 'string' ? response.text : ''
			const segments = Array.isArray(response.segments) ? response.segments : []
			const extraSrcs = Array.isArray(response.imageSrcs) ? response.imageSrcs : []
			return applySegmentsToDraft(
				request.tabId,
				text,
				segments,
				[...imageSrcsFromSegments(segments), ...extraSrcs],
				response.url ?? url,
			)
		}
		case 'startImagePick': {
			const role = request.role === 'context' ? 'context' : 'input'
			imagePickRoles.set(request.tabId, role)
			await savePickRole(IMAGE_PICK_STORAGE_KEY, request.tabId, role)
			const started = await sendToContent(request.tabId, { type: 'capture:startImagePick', role })
			if (!started.ok) {
				imagePickRoles.delete(request.tabId)
				await savePickRole(IMAGE_PICK_STORAGE_KEY, request.tabId, null)
			}
			return started
		}
		case 'stopImagePick':
			imagePickRoles.delete(request.tabId)
			await savePickRole(IMAGE_PICK_STORAGE_KEY, request.tabId, null)
			return sendToContent(request.tabId, { type: 'capture:stopImagePick' })
		case 'startRegionPick': {
			const role = request.role === 'context' ? 'context' : 'input'
			regionPickRoles.set(request.tabId, role)
			await savePickRole(REGION_PICK_STORAGE_KEY, request.tabId, role)
			const started = await sendToContent(request.tabId, { type: 'capture:startRegionPick', role })
			if (!started.ok) {
				regionPickRoles.delete(request.tabId)
				await savePickRole(REGION_PICK_STORAGE_KEY, request.tabId, null)
			}
			return started
		}
		case 'listModels': {
			const draft = findEndpointDraft(request.endpointDraft)
			if (!draft) return { ok: false, code: 'BAD_RESPONSE' } satisfies ApiError
			const settingsBefore = (await readSettings(localArea)).settings
			const stored =
				typeof draft.id === 'string'
					? settingsBefore.endpoints.list.find((e) => e.id === draft.id)
					: undefined
			if (
				!request.force &&
				stored?.models &&
				Date.now() - stored.models.fetchedAt < 24 * 60 * 60 * 1000 &&
				stored.url === draft.url &&
				stored.apiType === draft.apiType &&
				(stored.apiKey ?? '') === (draft.apiKey ?? '') &&
				(stored.modelsUrl ?? '') === (draft.modelsUrl ?? '')
			) {
				return { ok: true, models: stored.models.list, fetchedAt: stored.models.fetchedAt }
			}
			const result = await fetchModelList(draft as Parameters<typeof fetchModelList>[0])
			if (result.ok && typeof draft.id === 'string') {
				// Re-read settings after the fetch so concurrent edits or deletions are not overwritten.
				const fresh = (await readSettings(localArea)).settings
				const freshEntry = fresh.endpoints.list.find((e) => e.id === draft.id)
				if (
					freshEntry &&
					freshEntry.url === draft.url &&
					freshEntry.apiType === draft.apiType &&
					(freshEntry.apiKey ?? '') === (draft.apiKey ?? '') &&
					(freshEntry.modelsUrl ?? '') === (draft.modelsUrl ?? '')
				) {
					const list = fresh.endpoints.list.map((endpoint) =>
						endpoint.id === draft.id
							? { ...endpoint, models: { list: result.models, fetchedAt: result.fetchedAt } }
							: endpoint,
					)
					await writeSettingsKey(localArea, 'endpoints', { ...fresh.endpoints, list })
				}
			}
			return result
		}
		case 'testEndpoint': {
			const draft = findEndpointDraft(request.endpointDraft)
			if (!draft || typeof draft.model !== 'string')
				return { ok: false, code: 'BAD_RESPONSE' } satisfies ApiError
			return testEndpoint({
				url: draft.url as string,
				model: draft.model,
				apiKey: draft.apiKey ?? '',
				apiType: draft.apiType!,
				maxTokens: draft.maxTokens,
				rolePlacement: draft.rolePlacement ?? 'system',
			})
		}
		case 'testRagEndpoint': {
			const draft = findRagDraft(request.ragDraft)
			if (!draft) return { ok: false, code: 'BAD_RESPONSE' } satisfies ApiError
			return testRagEndpoint(draft)
		}
		case 'capture:getSelection':
		case 'capture:startImagePick':
		case 'capture:stopImagePick':
		case 'capture:startRegionPick':
			return { ok: false, code: 'UNSUPPORTED' } satisfies ApiError
		case 'capture:regionPicked': {
			if (sender.tab?.id === undefined) return { ok: false, code: 'NO_TAB' } satisfies ApiError
			const tabId = sender.tab.id
			const sourceUrl = request.sourceUrl ?? sender.tab.url ?? ''
			if (sourceUrl && !isAllowedTabUrl(sourceUrl)) {
				return { ok: false, code: 'RESTRICTED_URL' } satisfies ApiError
			}
			const segments = Array.isArray(request.segments) ? request.segments : []
			const text = typeof request.text === 'string' ? request.text : ''
			const savedRole = await takeSavedPickRole(REGION_PICK_STORAGE_KEY, tabId)
			const role = request.role ?? savedRole ?? regionPickRoles.get(tabId) ?? 'input'
			regionPickRoles.delete(tabId)
			const applied =
				role === 'context'
					? await applyRegionToContext(tabId, text, segments)
					: await applySegmentsToDraft(
							tabId,
							text,
							segments,
							imageSrcsFromSegments(segments),
							sourceUrl,
						)
			await suppressCurrentPageSelection(tabId, sender.frameId)
			const failedImages = applied.ok && 'failedImages' in applied ? (applied.failedImages ?? 0) : 0
			if (!applied.ok || failedImages > 0) flagTabBadge(tabId)
			await openPopupOrBadge(tabId, role === 'context')
			return applied
		}
		case 'capture:imagePicked': {
			if (sender.tab?.id === undefined) return { ok: false, code: 'NO_TAB' } satisfies ApiError
			const tabId = sender.tab.id
			const savedRole = await takeSavedPickRole(IMAGE_PICK_STORAGE_KEY, tabId)
			const role = request.role ?? savedRole ?? imagePickRoles.get(tabId) ?? 'input'
			imagePickRoles.delete(tabId)
			const loaded = await loadImageCapture(
				tabId,
				request.srcUrl,
				request.sourceUrl ?? sender.tab.url ?? '',
				request.dataUrl,
				role,
			)
			if (loaded.ok) {
				await setCaptureError(tabId, null)
				await suppressCurrentPageSelection(tabId)
			} else {
				await setCaptureError(tabId, loaded.code)
				flagTabBadge(tabId)
				await openPopupOrBadge(tabId)
			}
			return loaded
		}
	}
}

const extensionBaseUrl = chrome.runtime.getURL('')

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
	if (!isProtocolRequest(message)) return false
	if (sender.id !== chrome.runtime.id) return false
	if (!isAllowedBackgroundSender(message, sender, chrome.runtime.id, extensionBaseUrl)) {
		sendResponse({ ok: false, code: 'UNSUPPORTED' } satisfies ApiError)
		return true
	}
	void (async () => {
		await ready
		try {
			sendResponse(await handle(message, sender))
		} catch (error) {
			sendResponse({ ok: false, code: 'STORAGE_ERROR', detail: toMessage(error) })
		}
	})()
	return true
})

export { readSettings }
