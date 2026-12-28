import { describe, expect, it } from 'vitest'
import { selectedImageSrcs, selectionSegments } from '../../src/lib/capture/selection'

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
