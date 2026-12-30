import { describe, expect, it } from 'vitest'
import {
	commonParentElement,
	imageCandidateUrls,
	segmentsFromNode,
	reconcileSelectionImages,
	selectedImageSrcs,
	selectionSegments,
} from '../../src/lib/capture/selection'

function makeSelection(accepted: object[], rangeCount = 1) {
	const selection = {
		rangeCount,
		getRangeAt: () => ({
			intersectsNode: (node: Node) => accepted.includes(node as unknown as object),
		}),
	}
	return selection
}

describe('selectedImageSrcs', () => {
	it('returns only images intersecting the selection ranges', () => {
		const inside = { src: 'https://example.com/a.png' }
		const outside = { src: 'https://example.com/b.png' }
		const current = { currentSrc: 'https://example.com/cdn.png', src: 'https://example.com/c.png' }
		const urls = selectedImageSrcs(makeSelection([inside, current]) as unknown as Selection, [
			outside,
			inside,
			current,
		])
		expect(urls).toEqual(['https://example.com/a.png', 'https://example.com/cdn.png'])
	})

	it('deduplicates, skips non-http urls and caps the number of images', () => {
		const imgs = [
			{ src: 'https://example.com/1.png' },
			{ src: 'https://example.com/1.png' },
			{ src: 'data:image/png;base64,AAAA' },
			{ src: 'https://example.com/2.png' },
			{ src: 'https://example.com/3.png' },
			{ src: 'https://example.com/4.png' },
			{ src: 'https://example.com/5.png' },
		]
		const urls = selectedImageSrcs(makeSelection(imgs) as unknown as Selection, imgs)
		expect(urls).toEqual([
			'https://example.com/1.png',
			'https://example.com/2.png',
			'https://example.com/3.png',
			'https://example.com/4.png',
		])
	})

	it('returns an empty list without an active selection', () => {
		const img = { src: 'https://example.com/a.png' }
		expect(selectedImageSrcs(null, [img])).toEqual([])
		expect(selectedImageSrcs(makeSelection([], 0) as unknown as Selection, [img])).toEqual([])
	})
})

describe('selectionSegments', () => {
	it('preserves DOM order of text and images and resolves relative urls', () => {
		const text = (value: string) => ({ nodeType: 3, nodeValue: value })
		const img = (src: string) => ({
			nodeType: 1,
			tagName: 'IMG',
			getAttribute: (name: string) => (name === 'src' ? src : null),
		})
		const el = (tagName: string, childNodes: unknown[]) => ({ nodeType: 1, tagName, childNodes })
		const fragment = {
			nodeType: 11,
			childNodes: [
				text('Erste Behauptung '),
				el('STRONG', [text('im Detail'), text(' mit Suffix')]),
				img('/pic-1.png'),
				text('\n  '),
				el('P', [text('Zweite Behauptung'), img('https://cdn.example.com/pic-2.png')]),
			],
		}
		const selection = {
			rangeCount: 1,
			getRangeAt: () => ({ cloneContents: () => fragment }),
		}
		const segments = selectionSegments(selection as never, 'https://example.com/artikel')
		expect(segments).toEqual([
			{ type: 'text', text: 'Erste Behauptung im Detail mit Suffix' },
			{ type: 'image', src: 'https://example.com/pic-1.png' },
			{ type: 'text', text: 'Zweite Behauptung' },
			{ type: 'image', src: 'https://cdn.example.com/pic-2.png' },
		])
	})

	it('caps images and drops whitespace-only text gaps', () => {
		const text = (value: string) => ({ nodeType: 3, nodeValue: value })
		const img = (src: string) => ({
			nodeType: 1,
			tagName: 'IMG',
			src,
			getAttribute: (name: string) => (name === 'src' ? src : null),
		})
		const fragment = {
			nodeType: 11,
			childNodes: [
				text('  '),
				img('https://example.com/1.png'),
				text(' '),
				img('https://example.com/2.png'),
				img('https://example.com/3.png'),
			],
		}
		const selection = { rangeCount: 1, getRangeAt: () => ({ cloneContents: () => fragment }) }
		expect(selectionSegments(selection as never, 'https://example.com/', 2)).toEqual([
			{ type: 'image', src: 'https://example.com/1.png' },
			{ type: 'image', src: 'https://example.com/2.png' },
		])
	})
})

describe('commonParentElement', () => {
	const root = { id: 'root', parentElement: null as unknown as { id: string } | null }
	const body = { id: 'body', parentElement: root as never }
	const left = { id: 'left', parentElement: body as never }
	const leftChild = { id: 'leftChild', parentElement: left as never }
	const right = { id: 'right', parentElement: body as never }

	it('returns the element itself for a single click (start equals end)', () => {
		expect(commonParentElement(leftChild, leftChild)).toBe(leftChild)
	})

	it('returns the first common parent for two nested elements', () => {
		expect(commonParentElement(leftChild, left)).toBe(left)
		expect(commonParentElement(left, leftChild)).toBe(left)
	})

	it('finds the lowest shared ancestor across sibling branches', () => {
		expect(commonParentElement(leftChild, right)).toBe(body)
	})

	it('handles null inputs', () => {
		expect(commonParentElement(left, null)).toBe(left)
		expect(commonParentElement(null, null)).toBeNull()
	})
})

describe('segmentsFromNode', () => {
	it('extracts segments from an element subtree, including script/style filtering', () => {
		const text = (value: string) => ({ nodeType: 3, nodeValue: value })
		const el = (tagName: string, childNodes: unknown[]) => ({ nodeType: 1, tagName, childNodes })
		const root = el('DIV', [
			el('P', [text('Behauptung eins')]),
			el('SCRIPT', [text('evil()')]),
			{
				nodeType: 1,
				tagName: 'IMG',
				getAttribute: (name: string) => (name === 'src' ? '/bild.png' : null),
			},
		])
		expect(segmentsFromNode(root as never, 'https://example.com/')).toEqual([
			{ type: 'text', text: 'Behauptung eins' },
			{ type: 'image', src: 'https://example.com/bild.png' },
		])
	})

	it('handles a root element that is itself an image', () => {
		const img = {
			nodeType: 1,
			tagName: 'IMG',
			src: 'https://example.com/direkt.png',
			childNodes: [],
		}
		expect(segmentsFromNode(img as never, 'https://example.com/')).toEqual([
			{ type: 'image', src: 'https://example.com/direkt.png' },
		])
	})
})

describe('selection text separators and image resolution (Sprint 2)', () => {
	const text = (value: string) => ({ nodeType: 3, nodeValue: value })
	const el = (tagName: string, childNodes: unknown[]) => ({ nodeType: 1, tagName, childNodes })
	const selectFrag = (frag: unknown) => ({
		rangeCount: 1,
		getRangeAt: () => ({ cloneContents: () => frag }),
	})

	it('keeps inline whitespace between spans so words do not glue together', () => {
		const frag = el('SPAN', [
			el('SPAN', [text('Klimawandel')]),
			text(' '),
			el('SPAN', [text('ist real')]),
		])
		expect(selectionSegments(selectFrag(frag) as never, 'https://example.com/')).toEqual([
			{ type: 'text', text: 'Klimawandel ist real' },
		])
	})

	it('inserts separators at block boundaries instead of concatenating paragraphs', () => {
		const frag = el('DIV', [el('P', [text('Alpha')]), el('P', [text('Beta')])])
		expect(selectionSegments(selectFrag(frag) as never, 'https://example.com/')).toEqual([
			{ type: 'text', text: 'Alpha Beta' },
		])
	})

	it('resolves srcset when src="" without falling back to the page URL', () => {
		const lazy = {
			nodeType: 1,
			tagName: 'IMG',
			src: 'https://example.com/article',
			getAttribute: (name: string) => {
				if (name === 'src') return ''
				if (name === 'srcset')
					return 'https://cdn.example.com/img-800.jpg 800w, https://cdn.example.com/img-400.jpg 400w'
				return null
			},
		}
		expect(selectionSegments(selectFrag(lazy) as never, 'https://example.com/article')).toEqual([
			{ type: 'image', src: 'https://cdn.example.com/img-800.jpg' },
		])
	})

	it('prefers currentSrc on live nodes and reconciles missing live images into segments', () => {
		const liveImg = {
			nodeType: 1,
			tagName: 'IMG',
			currentSrc: 'https://cdn.example.com/full.jpg',
			src: 'https://cdn.example.com/thumb.jpg',
			getAttribute: (name: string) => (name === 'src' ? 'https://cdn.example.com/thumb.jpg' : null),
		}
		const segs = selectionSegments(selectFrag(liveImg) as never, 'https://example.com/')
		expect(segs).toEqual([{ type: 'image', src: 'https://cdn.example.com/full.jpg' }])

		const reconciled = reconcileSelectionImages(
			[
				{ type: 'text', text: 'Text davor' },
				{ type: 'image', src: 'https://cdn.example.com/thumb.jpg' },
			],
			['https://cdn.example.com/full.jpg', 'https://cdn.example.com/second-current.jpg'],
			new Map([['https://cdn.example.com/thumb.jpg', 'https://cdn.example.com/full.jpg']]),
		)
		expect(reconciled.imageSrcs).toEqual([
			'https://cdn.example.com/full.jpg',
			'https://cdn.example.com/second-current.jpg',
		])
		expect(reconciled.segments.filter((s) => s.type === 'image')).toHaveLength(2)
	})

	it('maps all srcset and data-src variants of one img to its single live image', () => {
		const attrs: Record<string, string> = {
			src: '',
			srcset: 'https://cdn.example.com/img-400.jpg 400w, https://cdn.example.com/img-800.jpg 800w',
			'data-src': 'https://cdn.example.com/lazy.jpg',
		}
		const liveImg = {
			nodeType: 1,
			tagName: 'IMG',
			currentSrc: 'https://cdn.example.com/img-800.jpg',
			src: '',
			getAttribute: (name: string) => attrs[name] ?? null,
		}
		// Clone without currentSrc falls back to the first srcset candidate.
		const clonedImg = { ...liveImg, currentSrc: '' }
		const raw = selectionSegments(selectFrag(clonedImg) as never, 'https://example.com/')
		expect(raw).toEqual([{ type: 'image', src: 'https://cdn.example.com/img-400.jpg' }])

		const srcAliases = new Map<string, string>()
		for (const url of imageCandidateUrls(liveImg, 'https://example.com/')) {
			srcAliases.set(url, liveImg.currentSrc)
		}
		const reconciled = reconcileSelectionImages(raw, [liveImg.currentSrc], srcAliases)
		expect(reconciled.imageSrcs).toEqual(['https://cdn.example.com/img-800.jpg'])
		expect(reconciled.segments).toEqual([
			{ type: 'image', src: 'https://cdn.example.com/img-800.jpg' },
		])
	})

	it('does not alias a blank src attribute to the page url', () => {
		const node = {
			nodeType: 1,
			currentSrc: '',
			src: 'https://example.com/article',
			getAttribute: (name: string) => (name === 'src' ? '' : null),
		}
		expect(imageCandidateUrls(node, 'https://example.com/article')).toEqual([])
	})
})
