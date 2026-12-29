import { describe, expect, it } from 'vitest'
import {
	canonicalVideoUrl,
	isVideoFileUrl,
	videoKindFor,
	withinImageSourceLimit,
	withinVideoLimit,
	youtubeWatchUrlFrom,
} from '../../src/lib/capture/video'

describe('video URL resolution', () => {
	it('canonicalises YouTube watch URLs, shorts and youtu.be', () => {
		expect(youtubeWatchUrlFrom('https://www.youtube.com/watch?v=abc123&t=4')).toBe(
			'https://www.youtube.com/watch?v=abc123',
		)
		expect(youtubeWatchUrlFrom('https://youtube.com/shorts/xyz99')).toBe(
			'https://www.youtube.com/watch?v=xyz99',
		)
		expect(youtubeWatchUrlFrom('https://youtu.be/abc123?si=x')).toBe(
			'https://www.youtube.com/watch?v=abc123',
		)
		expect(youtubeWatchUrlFrom('https://example.com/watch?v=abc')).toBeNull()
	})

	it('detects direct video files and excludes non-video URLs', () => {
		expect(isVideoFileUrl('https://cdn.example.com/clip.mp4')).toBe(true)
		expect(isVideoFileUrl('https://cdn.example.com/clip.WEBM?x=1')).toBe(true)
		expect(isVideoFileUrl('https://cdn.example.com/clip.php')).toBe(false)
		expect(videoKindFor('https://cdn.example.com/clip.mp4')).toBe('file')
		expect(videoKindFor('https://youtu.be/abc')).toBe('youtube')
		expect(videoKindFor('https://example.com/page')).toBeNull()
		expect(canonicalVideoUrl('https://example.com/page')).toBeNull()
	})

	it('enforces the 15 MB video and 20 MB image-source limits', () => {
		expect(withinVideoLimit(15 * 1024 * 1024)).toBe(true)
		expect(withinVideoLimit(15 * 1024 * 1024 + 1)).toBe(false)
		expect(withinImageSourceLimit(20 * 1024 * 1024)).toBe(true)
		expect(withinImageSourceLimit(20 * 1024 * 1024 + 1)).toBe(false)
	})
})
