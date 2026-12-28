export const MAX_SELECTION_IMAGES = 4

import type { PageSelectionSegment } from '../model/types'

export interface MinimalNode {
	nodeType: number
	nodeValue?: string | null
	textContent?: string | null
	tagName?: string
	childNodes?: ArrayLike<MinimalNode>
	src?: string
	getAttribute?: (name: string) => string | null
}

function resolveHttpUrl(raw: string | undefined, baseUrl: string): string | null {
	if (!raw) return null
	try {
		const url = new URL(raw, baseUrl).href
		return /^https?:/i.test(url) ? url : null
	} catch {
		return null
	}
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
				const url = resolveHttpUrl(node.getAttribute?.('src') ?? node.src, baseUrl)
				if (!url || seen.has(url) || imageCount >= max) return
				seen.add(url)
				imageCount++
				raw.push({ type: 'image', src: url })
				return
			}
		}
		const children = node.childNodes
		if (!children) return
		for (let i = 0; i < children.length; i++) walk(children[i])
	}

	for (const root of roots) walk(root)

	// Merge neighbouring text nodes and drop pure-whitespace gaps.
	const merged: PageSelectionSegment[] = []
	for (const seg of raw) {
		if (seg.type === 'text') {
			if (!seg.text.trim()) continue
			const last = merged[merged.length - 1]
			if (last && last.type === 'text') last.text += seg.text
			else merged.push({ ...seg })
		} else {
			merged.push(seg)
		}
	}
	return merged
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
