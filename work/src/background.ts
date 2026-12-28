/// <reference types="chrome" />

import en from './i18n/en'
import de from './i18n/de'
import es from './i18n/es'
import fr from './i18n/fr'
import pt from './i18n/pt'
import { Coordinator } from './lib/run/coordinator'
import { SessionStore } from './lib/storage/session'
import {
	chromeLocalArea,
	chromeSessionArea,
	readSettings,
	writeSettingsKey,
} from './lib/storage/local'
import { migrate } from './lib/model/migrate'
import type {
	ApiError,
	ErrorCode,
	InputPart,
	PageSelectionSegment,
	Snapshot,
} from './lib/model/types'
import { isProtocolRequest, type ProtocolRequest } from './lib/messages/protocol'
import { deleteMedia, deleteMediaForTab, getMedia, putMedia } from './lib/storage/media'
import { KEYS, isUiLanguage, newId } from './lib/model/schema'
import { fetchModelList, findEndpointDraft, testEndpoint } from './lib/run/providers/models'
import { IMAGE_SOURCE_MAX_BYTES, VIDEO_MAX_BYTES } from './lib/capture/video'
import { initLocaleSync } from './lib/ui/i18n'
import {
	chromeContentBridge,
	isAllowedTabUrl,
	sendToContentScript,
} from './lib/capture/contentScript'

type Locale = 'en' | 'de' | 'es' | 'fr' | 'pt'

function getTranslations(language?: string) {
	const uiLang = language && language !== 'auto' ? language : chrome.i18n.getUILanguage()
	if (uiLang.startsWith('de')) return de
	if (uiLang.startsWith('es')) return es
	if (uiLang.startsWith('fr')) return fr
	if (uiLang.startsWith('pt')) return pt
	return en
}

let L = getTranslations()
const localArea = chromeLocalArea()
const session = new SessionStore(chromeSessionArea())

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
		L = getTranslations(isUiLanguage(ui?.language) ? ui.language : 'auto')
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
			id: 'fact-check-image',
			title: L.contextMenuImage,
			contexts: ['image'],
		})
		chrome.contextMenus.create({
			id: 'fact-check-image-context',
			title: L.contextMenuImageContext,
			contexts: ['image'],
		})
		chrome.contextMenus.create({
			id: 'fact-check-text',
			title: L.contextMenuText,
			contexts: ['selection'],
		})
		chrome.contextMenus.create({
			id: 'fact-check-text-context',
			title: L.contextMenuContext,
			contexts: ['selection'],
		})
		chrome.contextMenus.create({
			id: 'fact-check-video',
			title:
				typeof (L as Record<string, unknown>).contextMenuVideo === 'string'
					? String((L as Record<string, unknown>).contextMenuVideo)
					: 'Video fact-check',
			contexts: ['video'],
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

chrome.tabs.onRemoved.addListener((tabId) => {
	imagePickRoles.delete(tabId)
	regionPickRoles.delete(tabId)
	void coordinator.handleTabRemoved(tabId).catch(() => {})
	void deleteMediaForTab(tabId).catch(() => {})
})

chrome.tabs.onReplaced.addListener((addedTabId, removedTabId) => {
	void coordinator.handleTabReplaced(removedTabId, addedTabId).catch(() => {})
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
		}
		return { selection, canPrefill: true, canPick: true }
	} catch {
		return { selection: null, canPrefill: false, canPick: false }
	}
}

function imageSrcsFromSegments(segments: PageSelectionSegment[]): string[] {
	return segments.filter((s) => s.type === 'image').map((s) => (s as { src: string }).src)
}

async function applySegmentsToDraft(
	tabId: number,
	text: string,
	segments: PageSelectionSegment[],
	rawImageSrcs: unknown[],
	url: string,
): Promise<Awaited<ReturnType<typeof coordinator.pageSelectionFromContent>>> {
	const rawSrcs = rawImageSrcs
		.filter((s, i, arr): s is string => typeof s === 'string' && arr.indexOf(s) === i)
		.slice(0, 4)
	if (!text.trim() && rawSrcs.length === 0) {
		return { ok: true, draft: session.getDraft(tabId) }
	}
	const mediaIds: string[] = []
	const srcToMediaId = new Map<string, string>()
	for (const src of rawSrcs) {
		const scaled = await fetchScaledDataUrl(src)
		if (!scaled.ok) continue
		const mediaId = newId()
		await putMedia({
			id: mediaId,
			tabId,
			kind: 'image',
			mimeType: 'image/jpeg',
			dataUrl: scaled.dataUrl,
			createdAt: Date.now(),
		})
		mediaIds.push(mediaId)
		srcToMediaId.set(src, mediaId)
	}
	if (!text.trim() && mediaIds.length === 0) {
		return { ok: false, code: 'IMAGE_UNAVAILABLE' } satisfies ApiError
	}
	const parts = buildInputParts(segments, srcToMediaId)
	return coordinator.pageSelectionFromContent(
		tabId,
		text,
		url,
		mediaIds.length > 0
			? { mediaIds, mimeType: 'image/jpeg', parts: parts.length ? parts : undefined }
			: undefined,
	)
}

/** Stores images from a picked region and appends them and the region text to the context. */
async function applyRegionToContext(
	tabId: number,
	text: string,
	segments: PageSelectionSegment[],
): Promise<{ ok: true; draft: ReturnType<typeof session.getDraft> } | ApiError> {
	const rawSrcs = imageSrcsFromSegments(segments)
		.filter((s, i, arr) => arr.indexOf(s) === i)
		.slice(0, 4)
	const mediaIds: string[] = []
	for (const src of rawSrcs) {
		const scaled = await fetchScaledDataUrl(src)
		if (!scaled.ok) continue
		const mediaId = newId()
		await putMedia({
			id: mediaId,
			tabId,
			kind: 'image',
			mimeType: 'image/jpeg',
			dataUrl: scaled.dataUrl,
			createdAt: Date.now(),
		})
		mediaIds.push(mediaId)
	}
	if (!text.trim() && rawSrcs.length > 0 && mediaIds.length === 0) {
		return { ok: false, code: 'IMAGE_UNAVAILABLE' } satisfies ApiError
	}
	return coordinator.addContextRegion(tabId, text, mediaIds)
}

function buildInputParts(
	segments: PageSelectionSegment[],
	srcToMediaId: Map<string, string>,
): InputPart[] {
	const parts: InputPart[] = []
	for (const seg of segments) {
		if (!seg || (seg.type !== 'text' && seg.type !== 'image')) continue
		if (seg.type === 'text') {
			if (!seg.text.trim()) continue
			const last = parts[parts.length - 1]
			if (last && last.type === 'text') last.text += seg.text
			else parts.push({ type: 'text', text: seg.text })
		} else {
			const mediaId = srcToMediaId.get(seg.src)
			if (mediaId) parts.push({ type: 'image', mediaId })
		}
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
		if (!response.ok) return { ok: false, code: 'IMAGE_UNAVAILABLE' }
		const length = Number(response.headers.get('content-length') ?? '0')
		if (length > IMAGE_SOURCE_MAX_BYTES) return { ok: false, code: 'IMAGE_TOO_LARGE' }
		const blob = await response.blob()
		if (blob.size > IMAGE_SOURCE_MAX_BYTES) return { ok: false, code: 'IMAGE_TOO_LARGE' }
		const dataUrl = await dataUrlFromBlob(await scaleImageBlob(blob))
		return { ok: true, dataUrl }
	} catch {
		return { ok: false, code: 'IMAGE_UNAVAILABLE' }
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

async function loadVideoCapture(
	tabId: number,
	url: string,
	videoKind: 'youtube' | 'file',
	sourceUrl: string,
	title: string,
): Promise<{ ok: true } | ApiError> {
	void title
	if (videoKind === 'youtube') {
		await coordinator.applyCapture(tabId, {
			kind: 'video',
			videoUrl: url,
			videoKind: 'youtube',
			sourceUrl,
			source: 'contextMenu',
		})
		return { ok: true }
	}
	try {
		const response = await fetch(url, { credentials: 'omit', cache: 'no-store', redirect: 'error' })
		if (!response.ok) return { ok: false, code: 'NO_VIDEO' }
		const length = Number(response.headers.get('content-length') ?? '0')
		if (length > VIDEO_MAX_BYTES) return { ok: false, code: 'VIDEO_TOO_LARGE' }
		const reader = response.body?.getReader()
		if (!reader) return { ok: false, code: 'NO_VIDEO' }
		const chunks: Uint8Array[] = []
		let total = 0
		for (;;) {
			const step = await reader.read()
			if (step.done) break
			total += step.value.byteLength
			if (total > VIDEO_MAX_BYTES) {
				await reader.cancel()
				return { ok: false, code: 'VIDEO_TOO_LARGE' }
			}
			chunks.push(step.value)
		}
		const mimeType = response.headers.get('content-type')?.split(';')[0] || 'video/mp4'
		const blob = new Blob(chunks as BlobPart[], { type: mimeType })
		const dataUrl = await dataUrlFromBlob(blob)
		const mediaId = newId()
		await putMedia({ id: mediaId, tabId, kind: 'video', mimeType, dataUrl, createdAt: Date.now() })
		await coordinator.applyCapture(tabId, {
			kind: 'video',
			mediaId,
			mimeType,
			videoUrl: url,
			videoKind: 'file',
			sourceUrl,
			source: 'contextMenu',
		})
		return { ok: true }
	} catch (error) {
		console.warn('Video capture failed:', toMessage(error))
		return { ok: false, code: 'NO_VIDEO' }
	}
}

async function handleContextMenu(
	info: chrome.contextMenus.OnClickData,
	tab?: chrome.tabs.Tab,
): Promise<void> {
	if (!tab?.id) return
	const tabId = tab.id
	const url = tab.url ?? ''
	if (info.menuItemId === 'fact-check-text-context') {
		await coordinator.applyCapture(tabId, {
			kind: 'text',
			role: 'context',
			text: info.selectionText ?? '',
			sourceUrl: url,
			source: 'contextMenu',
		})
		return
	}
	if (info.menuItemId === 'fact-check-text') {
		await coordinator.applyCapture(tabId, {
			kind: 'text',
			text: info.selectionText ?? '',
			sourceUrl: url,
			source: 'contextMenu',
		})
		return
	}
	if (info.menuItemId === 'fact-check-image') {
		await loadImageCapture(tabId, info.srcUrl ?? '', url)
		return
	}
	if (info.menuItemId === 'fact-check-image-context') {
		await loadImageCapture(tabId, info.srcUrl ?? '', url, undefined, 'context')
		return
	}
	if (info.menuItemId === 'fact-check-video') {
		try {
			const response = await chrome.tabs.sendMessage(tabId, { type: 'capture:resolveVideo' })
			if (response?.ok && typeof response.url === 'string') {
				await loadVideoCapture(
					tabId,
					response.url,
					response.videoKind === 'youtube' ? 'youtube' : 'file',
					response.pageUrl ?? url,
					response.title ?? tab.title ?? '',
				)
			}
		} catch {
			// no video resolution possible on this page
		}
	}
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
	void (async () => {
		try {
			await ready
			await handleContextMenu(info, tab)
			try {
				await chrome.action.openPopup()
			} catch {
				// pending capture stays and is offered on the next popup open
			}
		} catch (error) {
			console.error('Context menu action failed:', toMessage(error))
		}
	})()
})

async function sendToContent(tabId: number, message: unknown): Promise<{ ok: true } | ApiError> {
	const result = await sendToContentScript(chromeContentBridge, tabId, message)
	if (!result.ok) return { ok: false, code: result.code }
	return { ok: true }
}

async function handle(
	request: ProtocolRequest,
	sender: chrome.runtime.MessageSender,
): Promise<unknown> {
	switch (request.type) {
		case 'getSnapshot': {
			const capture = await captureFor(request.tabId)
			return { ok: true, ...(await coordinator.getSnapshot(request.tabId, capture)) }
		}
		case 'startRun':
			return coordinator.startRun(request.tabId)
		case 'cancelRun':
			return coordinator.cancelRun(request.runId)
		case 'resetDraft':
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
			imagePickRoles.set(request.tabId, request.role === 'context' ? 'context' : 'input')
			const started = await sendToContent(request.tabId, { type: 'capture:startImagePick' })
			if (!started.ok) imagePickRoles.delete(request.tabId)
			return started
		}
		case 'stopImagePick':
			imagePickRoles.delete(request.tabId)
			return sendToContent(request.tabId, { type: 'capture:stopImagePick' })
		case 'startRegionPick': {
			regionPickRoles.set(request.tabId, request.role === 'context' ? 'context' : 'input')
			const started = await sendToContent(request.tabId, { type: 'capture:startRegionPick' })
			if (!started.ok) regionPickRoles.delete(request.tabId)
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
				const list = settingsBefore.endpoints.list.map((endpoint) =>
					endpoint.id === draft.id
						? { ...endpoint, models: { list: result.models, fetchedAt: result.fetchedAt } }
						: endpoint,
				)
				await writeSettingsKey(localArea, 'endpoints', { ...settingsBefore.endpoints, list })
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
		case 'capture:getSelection':
		case 'capture:startImagePick':
		case 'capture:stopImagePick':
		case 'capture:startRegionPick':
		case 'capture:resolveVideo':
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
			const role = regionPickRoles.get(tabId) ?? 'input'
			regionPickRoles.delete(tabId)
			if (role === 'context') {
				return applyRegionToContext(tabId, text, segments)
			}
			return applySegmentsToDraft(tabId, text, segments, imageSrcsFromSegments(segments), sourceUrl)
		}
		case 'capture:imagePicked': {
			if (sender.tab?.id === undefined) return { ok: false, code: 'NO_TAB' } satisfies ApiError
			const role = imagePickRoles.get(sender.tab.id) ?? 'input'
			imagePickRoles.delete(sender.tab.id)
			return loadImageCapture(
				sender.tab.id,
				request.srcUrl,
				request.sourceUrl ?? sender.tab.url ?? '',
				request.dataUrl,
				role,
			)
		}
	}
}

function isApiError(value: unknown): value is ApiError {
	return typeof value === 'object' && value !== null && (value as { ok?: unknown }).ok === false
}

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
	if (!isProtocolRequest(message)) return false
	if (sender.id !== chrome.runtime.id) return false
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
