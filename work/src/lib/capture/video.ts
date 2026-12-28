export function youtubeWatchUrlFrom(input: string): string | null {
	let url: URL
	try {
		url = new URL(input)
	} catch {
		return null
	}
	const host = url.hostname.replace(/^www\./, '')
	if (host === 'youtu.be') {
		const id = url.pathname.slice(1).split('/')[0]
		return id ? 'https://www.youtube.com/watch?v=' + id : null
	}
	if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
		const v = url.searchParams.get('v')
		if (v) return 'https://www.youtube.com/watch?v=' + v
		const shorts = /^\/shorts\/([^/?#]+)/.exec(url.pathname)
		if (shorts) return 'https://www.youtube.com/watch?v=' + shorts[1]
	}
	return null
}

export function isVideoFileUrl(input: string): boolean {
	try {
		const url = new URL(input)
		return /\.(mp4|webm|mov|m4v)$/i.test(url.pathname)
	} catch {
		return false
	}
}

export type DetectedVideoKind = 'youtube' | 'file' | null

export function videoKindFor(input: string): DetectedVideoKind {
	if (youtubeWatchUrlFrom(input)) return 'youtube'
	if (isVideoFileUrl(input)) return 'file'
	return null
}

export function canonicalVideoUrl(input: string): string | null {
	const youtube = youtubeWatchUrlFrom(input)
	if (youtube) return youtube
	return isVideoFileUrl(input) ? input : null
}

export const VIDEO_MAX_BYTES = 15 * 1024 * 1024
export const IMAGE_SOURCE_MAX_BYTES = 20 * 1024 * 1024
export const IMAGE_MAX_EDGE = 1600
export const IMAGE_JPEG_QUALITY = 0.85

export function withinVideoLimit(bytes: number): boolean {
	return bytes <= VIDEO_MAX_BYTES
}

export function withinImageSourceLimit(bytes: number): boolean {
	return bytes <= IMAGE_SOURCE_MAX_BYTES
}
