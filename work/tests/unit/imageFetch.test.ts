import { describe, expect, it } from 'vitest'
import {
	canFetchImageInContent,
	imageDownloadFailureCode,
	isFirefoxUserAgent,
} from '../../src/lib/capture/imageFetch'

describe('canFetchImageInContent', () => {
	const pageUrl = 'https://www.spiegel.de/politik/artikel-123.html'

	it('allows same-origin, relative, data: and same-origin blob: URLs', () => {
		expect(canFetchImageInContent('https://www.spiegel.de/bild.jpg', pageUrl)).toBe(true)
		expect(canFetchImageInContent('/images/bild.jpg', pageUrl)).toBe(true)
		expect(canFetchImageInContent('data:image/png;base64,AAAA', pageUrl)).toBe(true)
		expect(canFetchImageInContent('blob:https://www.spiegel.de/1234-uuid', pageUrl)).toBe(true)
	})

	it('routes cross-origin CDN and blob: URLs to the background instead of a CORS fetch', () => {
		expect(
			canFetchImageInContent('https://cdn.prod.www.spiegel.de/images/f527ef95_w960.webp', pageUrl),
		).toBe(false)
		expect(canFetchImageInContent('blob:https://cdn.prod.www.spiegel.de/1234-uuid', pageUrl)).toBe(
			false,
		)
		expect(canFetchImageInContent('', pageUrl)).toBe(false)
	})
})

describe('imageDownloadFailureCode and isFirefoxUserAgent', () => {
	it('detects Firefox from its user agent', () => {
		expect(isFirefoxUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15) Firefox/162.0')).toBe(
			true,
		)
		expect(isFirefoxUserAgent('Mozilla/5.0 (Macintosh) Chrome/131.0.0.0 Safari/537.36')).toBe(false)
	})

	it('reports missing all-websites permission only in Firefox when not granted', () => {
		expect(imageDownloadFailureCode(false, true)).toBe('HOST_PERMISSION_MISSING')
		expect(imageDownloadFailureCode(true, true)).toBe('IMAGE_UNAVAILABLE')
		expect(imageDownloadFailureCode(false, false)).toBe('IMAGE_UNAVAILABLE')
	})
})
