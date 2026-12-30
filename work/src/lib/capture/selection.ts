export const MAX_SELECTION_IMAGES = 4

import type { PageSelectionSegment } from '../model/types'

export interface MinimalNode {
	nodeType: number
	nodeValue?: string | null
	textContent?: string | null
	tagName?: string
	childNodes?: ArrayLike<MinimalNode>
	src?: string
	currentSrc?: string
	getAttribute?: (name: string) => string | null
}

const BLOCK_TAGS = new Set([
	'P',
	'DIV',
	'SECTION',
	'ARTICLE',
	'LI',
	'UL',
	'OL',
	'H1',
	'H2',
	'H3',
	'H4',
	'H5',
	'H6',
	'BLOCKQUOTE',
	'PRE',
	'TR',
	'TABLE',
	'HEADER',
	'FOOTER',
	'ASIDE',
	'MAIN',
	'FIGURE',
	'FIGCAPTION',
	'DD',
	'DT',
])

function resolveHttpUrl(raw: string | undefined, baseUrl: string): string | null {
	if (!raw) return null
	try {
		const url = new URL(raw.trim(), baseUrl).href
		return /^https?:/i.test(url) ? url : null
	} catch {
		return null
	}
}

function firstSrcsetUrl(srcset: string | null | undefined): string | undefined {
	if (!srcset) return undefined
	const first = srcset.split(',')[0]?.trim()
	const url = first?.split(/\s+/)[0]
	return url || undefined
}

/**
 * Resolves an image URL from a DOM node or clone. Prefers currentSrc, handles
 * src="" with srcset, and avoids img.src which resolves src="" to the page URL.
 */
export function imageUrlFromNode(node: MinimalNode, baseUrl: string): string | null {
	const current = resolveHttpUrl(node.currentSrc || undefined, baseUrl)
	if (current) return current
	if (node.getAttribute) {
		const attrSrc = node.getAttribute('src')
		const attrUrl = resolveHttpUrl(attrSrc ?? undefined, baseUrl)
		if (attrUrl) return attrUrl
		const srcsetUrl =
			resolveHttpUrl(firstSrcsetUrl(node.getAttribute('srcset')), baseUrl) ??
			resolveHttpUrl(node.getAttribute('data-src') ?? undefined, baseUrl)
		if (srcsetUrl) return srcsetUrl
		// Only trust the .src property when no empty src="" attribute is present.
		if (attrSrc === null) return resolveHttpUrl(node.src, baseUrl)
		return null
	}
	return resolveHttpUrl(node.src, baseUrl)
}

/**
 * Returns every http(s) URL that imageUrlFromNode might resolve for this image
 * (on a clone without currentSrc, or on the live element). Used to alias all
 * fallback/srcset/data-src variants of one <img> to its single live URL.
 */
export function imageCandidateUrls(node: MinimalNode, baseUrl: string): string[] {
	const out: string[] = []
	const add = (url: string | null) => {
		if (url && !out.includes(url)) out.push(url)
	}
	add(resolveHttpUrl(node.currentSrc || undefined, baseUrl))
	const attrSrc = node.getAttribute?.('src') ?? null
	if (attrSrc?.trim()) {
		add(resolveHttpUrl(attrSrc, baseUrl))
		if (node.src) add(resolveHttpUrl(node.src, baseUrl))
	}
	const srcset = node.getAttribute?.('srcset')
	if (srcset) {
		for (const entry of srcset.split(',')) {
			const url = entry.trim().split(/\s+/)[0]
			add(resolveHttpUrl(url, baseUrl))
		}
	}
	add(resolveHttpUrl(node.getAttribute?.('data-src') ?? undefined, baseUrl))
	return out
}

/**
 * Extracts ordered text and image segments from the selected page region in DOM
 * order, using cloneContents() so partial text boundaries are respected.
 */
export function selectionSegments(
	selection: {
		rangeCount: number
		getRangeAt(index: number): { cloneContents(): MinimalNode }
	} | null,
	baseUrl: string,
	max = MAX_SELECTION_IMAGES,
): PageSelectionSegment[] {
	if (!selection || selection.rangeCount === 0) return []
	const roots: MinimalNode[] = []
	for (let r = 0; r < selection.rangeCount; r++) roots.push(selection.getRangeAt(r).cloneContents())
	return segmentsFromRoots(roots, baseUrl, max)
}

function segmentsFromRoots(
	roots: MinimalNode[],
	baseUrl: string,
	max: number,
): PageSelectionSegment[] {
	const raw: PageSelectionSegment[] = []
	const seen = new Set<string>()
	let imageCount = 0

	const walk = (node: MinimalNode): void => {
		if (node.nodeType === 3) {
			const text = node.nodeValue ?? node.textContent ?? ''
			if (text) raw.push({ type: 'text', text })
			return
		}
		if (node.nodeType === 1) {
			const tag = (node.tagName ?? '').toUpperCase()
			if (tag === 'SCRIPT' || tag === 'STYLE') return
			if (tag === 'IMG') {
				const url = imageUrlFromNode(node, baseUrl)
				if (!url || seen.has(url) || imageCount >= max) return
				seen.add(url)
				imageCount++
				raw.push({ type: 'image', src: url })
				return
			}
			if (tag === 'BR') {
				raw.push({ type: 'text', text: ' ' })
				return
			}
			const isBlock = BLOCK_TAGS.has(tag)
			if (isBlock) raw.push({ type: 'text', text: ' ' })
			const children = node.childNodes
			if (children) {
				for (let i = 0; i < children.length; i++) walk(children[i])
			}
			if (isBlock) raw.push({ type: 'text', text: ' ' })
			return
		}
		const children = node.childNodes
		if (!children) return
		for (let i = 0; i < children.length; i++) walk(children[i])
	}

	for (const root of roots) walk(root)

	// Merge adjacent text runs (including whitespace nodes between inline elements),
	// then normalize whitespace and trim outer edges of each text segment.
	const merged: PageSelectionSegment[] = []
	for (const seg of raw) {
		if (seg.type === 'text') {
			const last = merged[merged.length - 1]
			if (last && last.type === 'text') last.text += seg.text
			else merged.push({ ...seg })
		} else {
			merged.push(seg)
		}
	}
	const out: PageSelectionSegment[] = []
	for (const seg of merged) {
		if (seg.type !== 'text') {
			out.push(seg)
			continue
		}
		const text = seg.text.replace(/\s+/g, ' ').trim()
		if (text) out.push({ type: 'text', text })
	}
	return out
}

/**
 * Maps cloned image URLs (often placeholders or srcset fallbacks) to live
 * currentSrc URLs and ensures every live image intersecting the selection is
 * present as an image segment so ordered payload parts never drop images.
 */
export function reconcileSelectionImages(
	segments: PageSelectionSegment[],
	liveImageSrcs: string[],
	srcAliases?: Map<string, string>,
	max = MAX_SELECTION_IMAGES,
): { segments: PageSelectionSegment[]; imageSrcs: string[] } {
	const out: PageSelectionSegment[] = []
	const seenImages = new Set<string>()
	for (const seg of segments) {
		if (seg.type === 'text') {
			if (seg.text.trim()) out.push({ type: 'text', text: seg.text })
			continue
		}
		const mapped = srcAliases?.get(seg.src) ?? seg.src
		if (!/^https?:/i.test(mapped) || seenImages.has(mapped) || seenImages.size >= max) continue
		seenImages.add(mapped)
		out.push({ type: 'image', src: mapped })
	}
	for (const src of liveImageSrcs) {
		if (!/^https?:/i.test(src) || seenImages.has(src) || seenImages.size >= max) continue
		seenImages.add(src)
		out.push({ type: 'image', src })
	}
	const imageSrcs = out
		.filter((s): s is { type: 'image'; src: string } => s.type === 'image')
		.map((s) => s.src)
	return { segments: out, imageSrcs }
}

/**
 * Extracts ordered text and image segments from a concrete element (including
 * the element itself when it is an image).
 */
export function segmentsFromNode(
	root: MinimalNode | null | undefined,
	baseUrl: string,
	max = MAX_SELECTION_IMAGES,
): PageSelectionSegment[] {
	if (!root) return []
	return segmentsFromRoots([root], baseUrl, max)
}

/**
 * Lowest common ancestor of two elements (or the element itself when equal).
 */
export function commonParentElement<T extends { parentElement: T | null }>(
	a: T | null,
	b: T | null,
): T | null {
	if (!a || !b) return a ?? b
	if (a === b) return a
	const ancestors = new Set<T>()
	for (let cur: T | null = a; cur; cur = cur.parentElement) ancestors.add(cur)
	for (let cur: T | null = b; cur; cur = cur.parentElement) {
		if (ancestors.has(cur)) return cur
	}
	return null
}

interface RangeLike {
	intersectsNode(node: Node): boolean
}

interface ImageLike {
	currentSrc?: string
	src: string
}

/**
 * Returns the http(s) URLs of images touched by the current page selection
 * (for example when a highlighted paragraph also spans inline images).
 */
export function selectedImageSrcs(
	selection: { rangeCount: number; getRangeAt(index: number): RangeLike } | null,
	images: Iterable<ImageLike>,
	max = MAX_SELECTION_IMAGES,
): string[] {
	if (!selection || selection.rangeCount === 0) return []
	const ranges: RangeLike[] = []
	for (let i = 0; i < selection.rangeCount; i++) ranges.push(selection.getRangeAt(i))
	const seen = new Set<string>()
	const out: string[] = []
	for (const img of images) {
		const url = img.currentSrc || img.src
		if (!url || seen.has(url) || !/^https?:/i.test(url)) continue
		if (!ranges.some((range) => range.intersectsNode(img as unknown as Node))) continue
		seen.add(url)
		out.push(url)
		if (out.length >= max) break
	}
	return out
}
