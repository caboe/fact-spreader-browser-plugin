/**
 * Content-script fetch only works without CORS trouble for same-origin and
 * blob: URLs (blob: is bound to this document and cannot be fetched by the
 * background). Cross-origin images go straight to the background, which has
 * host permissions and downloads them without page CORS restrictions.
 */
export function canFetchImageInContent(src: string, pageUrl: string): boolean {
	if (!src) return false
	if (src.startsWith('data:')) return true
	try {
		const pageOrigin = new URL(pageUrl).origin
		const targetOrigin = src.startsWith('blob:')
			? new URL(src).origin
			: new URL(src, pageUrl).origin
		return targetOrigin === pageOrigin
	} catch {
		return false
	}
}

export function isFirefoxUserAgent(userAgent: string): boolean {
	return userAgent.includes('Firefox/')
}

/**
 * Distinguishes "all websites" host permission missing (Firefox MV3 blocks
 * background fetch then, without a page-console CORS message) from an ordinary
 * download failure.
 */
export function imageDownloadFailureCode(
	hasAllUrlsHostPermission: boolean,
	isFirefox: boolean,
): 'IMAGE_UNAVAILABLE' | 'HOST_PERMISSION_MISSING' {
	return isFirefox && !hasAllUrlsHostPermission ? 'HOST_PERMISSION_MISSING' : 'IMAGE_UNAVAILABLE'
}
