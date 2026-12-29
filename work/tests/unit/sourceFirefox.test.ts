import { describe, expect, it } from 'vitest'
import { isSourceArchiveFile, shouldIgnore } from '../../scripts/source-firefox.mjs'

describe('source-firefox packaging filter', () => {
	it('excludes directory patterns as path segments, not loose suffixes', () => {
		expect(shouldIgnore('doc/response-config.png')).toBe(true)
		expect(shouldIgnore('images/screen.png')).toBe(true)
		expect(shouldIgnore('www/index.html')).toBe(true)
		expect(shouldIgnore('dist-chrome/background.js')).toBe(true)
		// A source file whose name merely contains "config" or ends with "doc" must not be filtered wrongly:
		expect(shouldIgnore('src/lib/config-doc.ts')).toBe(false)
		expect(isSourceArchiveFile('src/lib/config.ts')).toBe(true)
		expect(isSourceArchiveFile('src/lib/myconfig.ts')).toBe(true)
		expect(isSourceArchiveFile('foo-config-notes.txt')).toBe(false)
	})

	it('includes a lockfile and build inputs in the archive', () => {
		expect(isSourceArchiveFile('package.json')).toBe(true)
		expect(isSourceArchiveFile('bun.lockb')).toBe(true)
		expect(isSourceArchiveFile('tsconfig.json')).toBe(true)
		expect(isSourceArchiveFile('vite.scripts.config.ts')).toBe(true)
		expect(isSourceArchiveFile('package-lock.json')).toBe(false)
		expect(isSourceArchiveFile('tests/config.ts')).toBe(false)
	})
})
