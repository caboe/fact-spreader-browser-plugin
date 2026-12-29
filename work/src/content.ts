/// <reference types="chrome" />

import {
	commonParentElement,
	reconcileSelectionImages,
	segmentsFromNode,
	selectedImageSrcs,
	selectionSegments,
} from './lib/capture/selection'
import type { PageSelectionSegment } from './lib/model/types'

const MAX_EDGE = 1600
const JPEG_QUALITY = 0.85

let pickActive = false
let pickStyle: HTMLStyleElement | null = null

function selectionFromInput(element: Element | null): string {
	if (!element) return ''
	const tag = element.tagName
	if (tag !== 'TEXTAREA' && tag !== 'INPUT') return ''
	const field = element as HTMLInputElement | HTMLTextAreaElement
	try {
		const start = field.selectionStart
		const end = field.selectionEnd
		if (start === null || end === null || start === end) return ''
		return field.value.slice(start, end)
	} catch {
		return ''
	}
}

export function getSelectionText(): string {
	const windowSelection = window.getSelection()?.toString() ?? ''
	if (windowSelection.trim()) return windowSelection
	return selectionFromInput(document.activeElement)
}

function youtubeWatchUrl(): string | null {
	const host = location.hostname.replace(/^www\./, '')
	if (host === 'youtu.be') {
		const id = location.pathname.slice(1).split('/')[0]
		return id ? 'https://www.youtube.com/watch?v=' + id : null
	}
	if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
		const url = new URL(location.href)
		const v = url.searchParams.get('v')
		if (v) return 'https://www.youtube.com/watch?v=' + v
		const shorts = /^\/shorts\/([^/?#]+)/.exec(url.pathname)
		if (shorts) return 'https://www.youtube.com/watch?v=' + shorts[1]
	}
	return null
}

function firstVideoSource(): string | null {
	for (const video of Array.from(document.querySelectorAll('video'))) {
		const current = video.currentSrc || video.src
		if (current && /^https?:/.test(current)) return current
	}
	const og = document.querySelector('meta[property="og:video"]')?.getAttribute('content') ?? ''
	if (/^https?:/.test(og)) return og
	return null
}

function resolveVideo(): { url: string; kind: 'youtube' | 'file' } | null {
	const youtube = youtubeWatchUrl()
	if (youtube) return { url: youtube, kind: 'youtube' }
	const direct = firstVideoSource()
	if (direct) return { url: direct, kind: 'file' }
	return null
}

async function imageToDataUrl(src: string): Promise<string | null> {
	try {
		const response = await fetch(src, { credentials: 'omit' })
		const blob = await response.blob()
		const bitmap = await createImageBitmap(blob)
		const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height))
		const width = Math.max(1, Math.round(bitmap.width * scale))
		const height = Math.max(1, Math.round(bitmap.height * scale))
		const canvas = document.createElement('canvas')
		canvas.width = width
		canvas.height = height
		const context = canvas.getContext('2d')
		if (!context) return null
		context.drawImage(bitmap, 0, 0, width, height)
		bitmap.close?.()
		return canvas.toDataURL('image/jpeg', JPEG_QUALITY)
	} catch {
		// Tainted canvas or CORS restriction: the background retries with
		// createImageBitmap + OffscreenCanvas (phase 1 spike S7).
		return null
	}
}

function showPickHint(): void {
	if (pickStyle) return
	pickStyle = document.createElement('style')
	pickStyle.id = 'fs-content-pick-style'
	pickStyle.textContent =
		'html.fs-content-picking img { cursor: crosshair !important; outline: 2px solid #4e6fbe !important; }'
	document.documentElement.appendChild(pickStyle)
	document.documentElement.classList.add('fs-content-picking')
}

function hidePickHint(): void {
	pickStyle?.remove()
	pickStyle = null
	document.documentElement.classList.remove('fs-content-picking')
}

function pickClickHandler(event: MouseEvent): void {
	if (!pickActive) return
	const target = event.target as Element | null
	const img = target?.closest?.('img') as HTMLImageElement | null
	if (!img) return
	event.preventDefault()
	event.stopPropagation()
	event.stopImmediatePropagation()
	const src = img.currentSrc || img.src
	pickActive = false
	hidePickHint()
	document.removeEventListener('click', pickClickHandler, true)
	void (async () => {
		const dataUrl = src ? await imageToDataUrl(src) : null
		await chrome.runtime.sendMessage({
			type: 'capture:imagePicked',
			srcUrl: src,
			sourceUrl: location.href,
			dataUrl: dataUrl ?? undefined,
		})
	})()
}

function startImagePick(): void {
	if (pickActive) return
	stopRegionPick()
	pickActive = true
	showPickHint()
	document.addEventListener('click', pickClickHandler, true)
}

function stopImagePick(): void {
	pickActive = false
	hidePickHint()
	document.removeEventListener('click', pickClickHandler, true)
}

let regionPickActive = false
let regionPickRole: 'input' | 'context' = 'input'
let regionStartEl: Element | null = null
let regionHoverEl: Element | null = null
let regionCommonEl: Element | null = null
let regionChosenEl: Element | null = null
let regionStyle: HTMLStyleElement | null = null
let suppressNextClick = false

function ensureRegionStyle(): void {
	if (regionStyle) return
	regionStyle = document.createElement('style')
	regionStyle.id = 'fs-content-region-pick-style'
	regionStyle.textContent = [
		'html.fs-content-region-picking, html.fs-content-region-picking * { cursor: crosshair !important; user-select: none !important; }',
		'.fs-region-pick-hover { outline: 1px dashed #4e6fbe !important; outline-offset: 1px !important; }',
		'.fs-region-pick-common { outline: 3px solid #4e6fbe !important; outline-offset: 1px !important; background-color: rgba(78, 111, 190, 0.08) !important; }',
		'.fs-region-pick-chosen { outline: 3px solid #4e6fbe !important; outline-offset: 2px !important; }',
	].join('\n')
	;(document.head ?? document.documentElement).appendChild(regionStyle)
}

function setClassOn(el: Element | null, className: string, on: boolean): void {
	if (!el) return
	el.classList.toggle(className, on)
}

function clearRegionPreview(): void {
	setClassOn(regionHoverEl, 'fs-region-pick-hover', false)
	setClassOn(regionCommonEl, 'fs-region-pick-common', false)
	regionHoverEl = null
	regionCommonEl = null
}

function updateRegionPreview(current: Element | null): void {
	if (regionHoverEl !== current) {
		setClassOn(regionHoverEl, 'fs-region-pick-hover', false)
		regionHoverEl = current
		setClassOn(regionHoverEl, 'fs-region-pick-hover', true)
	}
	const common = commonParentElement(regionStartEl, current)
	if (regionCommonEl !== common) {
		setClassOn(regionCommonEl, 'fs-region-pick-common', false)
		regionCommonEl = common
		setClassOn(regionCommonEl, 'fs-region-pick-common', true)
	}
}

function eventElement(event: MouseEvent): Element | null {
	const pointed = document.elementFromPoint(event.clientX, event.clientY)
	if (pointed) return pointed
	const target = event.target as Node | null
	if (!target) return null
	return target.nodeType === 1 ? (target as Element) : target.parentElement
}

function regionHasContent(segments: PageSelectionSegment[]): boolean {
	return segments.some((s) => (s.type === 'text' ? s.text.trim().length > 0 : true))
}

function extractRegion(el: Element): {
	el: Element
	segments: PageSelectionSegment[]
	text: string
} {
	let current: Element | null = el
	let segments = segmentsFromNode(current, location.href)
	// If the hit element has no content of its own (e.g. an empty wrapper), widen
	// to the nearest ancestor that actually carries text or images.
	while (current.parentElement && !regionHasContent(segments) && current !== document.body) {
		current = current.parentElement
		segments = segmentsFromNode(current, location.href)
	}
	const innerText = (current as HTMLElement).innerText
	const text = (
		innerText ||
		segments
			.filter((s) => s.type === 'text')
			.map((s) => (s.type === 'text' ? s.text : ''))
			.join(' ')
	)
		.replace(/\s+/g, ' ')
		.trim()
	return { el: current, segments, text }
}

function regionMouseDownHandler(event: MouseEvent): void {
	if (!regionPickActive) return
	if (event.button !== 0) return
	event.preventDefault()
	event.stopPropagation()
	event.stopImmediatePropagation()
	regionStartEl = eventElement(event)
	updateRegionPreview(regionStartEl)
}

function regionMouseMoveHandler(event: MouseEvent): void {
	if (!regionPickActive) return
	updateRegionPreview(eventElement(event))
}

function regionMouseUpHandler(event: MouseEvent): void {
	if (!regionPickActive || event.button !== 0) return
	event.preventDefault()
	event.stopPropagation()
	event.stopImmediatePropagation()
	const endEl = eventElement(event)
	const chosen = commonParentElement(regionStartEl, endEl) ?? endEl
	const role = regionPickRole
	stopRegionPick()
	if (!chosen) return
	clearChosenRegion()
	regionChosenEl = chosen
	chosen.classList.add('fs-region-pick-chosen')
	const { segments, text } = extractRegion(chosen)
	suppressNextClick = true
	setTimeout(() => {
		suppressNextClick = false
	}, 0)
	void chrome.runtime.sendMessage({
		type: 'capture:regionPicked',
		text,
		segments,
		sourceUrl: location.href,
		role,
	})
}

function regionClickHandler(event: MouseEvent): void {
	if (!regionPickActive && !suppressNextClick) return
	event.preventDefault()
	event.stopPropagation()
	event.stopImmediatePropagation()
}

function regionSelectStartHandler(event: Event): void {
	if (!regionPickActive) return
	event.preventDefault()
}

function regionKeyDownHandler(event: KeyboardEvent): void {
	if (event.key !== 'Escape') return
	if (regionPickActive) {
		event.preventDefault()
		event.stopPropagation()
		stopRegionPick()
	} else if (regionChosenEl) {
		clearChosenRegion()
		document.removeEventListener('keydown', regionKeyDownHandler, true)
	} else {
		document.removeEventListener('keydown', regionKeyDownHandler, true)
	}
}

function clearChosenRegion(): void {
	if (regionChosenEl) regionChosenEl.classList.remove('fs-region-pick-chosen')
	regionChosenEl = null
}

function startRegionPick(role: 'input' | 'context' = 'input'): void {
	regionPickRole = role
	if (regionPickActive) return
	stopImagePick()
	ensureRegionStyle()
	clearChosenRegion()
	regionPickActive = true
	regionStartEl = null
	document.documentElement.classList.add('fs-content-region-picking')
	document.addEventListener('mousedown', regionMouseDownHandler, true)
	document.addEventListener('mousemove', regionMouseMoveHandler, true)
	document.addEventListener('mouseup', regionMouseUpHandler, true)
	document.addEventListener('click', regionClickHandler, true)
	document.addEventListener('selectstart', regionSelectStartHandler, true)
	document.addEventListener('keydown', regionKeyDownHandler, true)
}

function stopRegionPick(): void {
	if (!regionPickActive) return
	regionPickActive = false
	regionPickRole = 'input'
	regionStartEl = null
	clearRegionPreview()
	document.documentElement.classList.remove('fs-content-region-picking')
	document.removeEventListener('mousedown', regionMouseDownHandler, true)
	document.removeEventListener('mousemove', regionMouseMoveHandler, true)
	document.removeEventListener('mouseup', regionMouseUpHandler, true)
	// Keep the click suppressor until after the click that follows mouseup.
	setTimeout(() => document.removeEventListener('click', regionClickHandler, true), 0)
	document.removeEventListener('selectstart', regionSelectStartHandler, true)
	document.removeEventListener('keydown', regionKeyDownHandler, true)
}

const globalScope = globalThis as typeof globalThis & { __factSpreaderContentLoaded?: boolean }

if (!globalScope.__factSpreaderContentLoaded) {
	globalScope.__factSpreaderContentLoaded = true
	chrome.runtime.onMessage.addListener(
		(message: { type?: string; role?: string }, _sender, sendResponse) => {
			if (!message || typeof message.type !== 'string') return false
			switch (message.type) {
				case 'capture:getSelection': {
					const sel = window.getSelection()
					const rawSegments = selectionSegments(sel, location.href)
					const allImages = Array.from(document.querySelectorAll('img'))
					const liveSrcs = selectedImageSrcs(sel, allImages)
					const srcAliases = new Map<string, string>()
					if (sel && sel.rangeCount > 0) {
						const ranges = Array.from({ length: sel.rangeCount }, (_, i) => sel.getRangeAt(i))
						for (const img of allImages) {
							const live = (img.currentSrc || img.src || '').trim()
							if (!/^https?:/i.test(live)) continue
							if (!ranges.some((r) => r.intersectsNode(img))) continue
							srcAliases.set(live, live)
							const attr = img.getAttribute('src')
							if (attr?.trim()) {
								try {
									srcAliases.set(new URL(attr.trim(), location.href).href, live)
								} catch {
									// ignore invalid src attribute
								}
							}
							if (img.src) srcAliases.set(img.src, live)
						}
					}
					const { segments, imageSrcs } = reconcileSelectionImages(
						rawSegments,
						liveSrcs,
						srcAliases,
					)
					sendResponse({
						ok: true,
						text: getSelectionText(),
						imageSrcs,
						segments,
						url: location.href,
						title: document.title,
					})
					return false
				}
				case 'capture:resolveVideo': {
					const video = resolveVideo()
					if (!video) {
						sendResponse({ ok: false, code: 'NO_VIDEO' })
					} else {
						sendResponse({
							ok: true,
							kind: 'video',
							url: video.url,
							videoKind: video.kind,
							pageUrl: location.href,
							title: document.title,
						})
					}
					return false
				}
				case 'capture:startImagePick':
					startImagePick()
					sendResponse({ ok: true })
					return false
				case 'capture:stopImagePick':
					stopImagePick()
					sendResponse({ ok: true })
					return false
				case 'capture:startRegionPick':
					startRegionPick(message.role === 'context' ? 'context' : 'input')
					sendResponse({ ok: true })
					return false
			}
			return false
		},
	)
}
