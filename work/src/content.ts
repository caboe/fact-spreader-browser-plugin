/// <reference types="chrome" />

import { selectedImageSrcs, selectionSegments } from './lib/capture/selection'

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
	pickActive = true
	showPickHint()
	document.addEventListener('click', pickClickHandler, true)
}

function stopImagePick(): void {
	pickActive = false
	hidePickHint()
	document.removeEventListener('click', pickClickHandler, true)
}

const globalScope = globalThis as typeof globalThis & { __factSpreaderContentLoaded?: boolean }

if (!globalScope.__factSpreaderContentLoaded) {
	globalScope.__factSpreaderContentLoaded = true
	chrome.runtime.onMessage.addListener((message: { type?: string }, _sender, sendResponse) => {
		if (!message || typeof message.type !== 'string') return false
		switch (message.type) {
			case 'capture:getSelection': {
				const sel = window.getSelection()
				const segments = selectionSegments(sel, location.href)
				const imageSrcs = segments
					.filter((s) => s.type === 'image')
					.map((s) => (s.type === 'image' ? s.src : ''))
					.filter(Boolean)
				const fallbackSrcs = imageSrcs.length
					? imageSrcs
					: selectedImageSrcs(sel, Array.from(document.querySelectorAll('img')))
				sendResponse({
					ok: true,
					text: getSelectionText(),
					imageSrcs: fallbackSrcs,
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
		}
		return false
	})
}
