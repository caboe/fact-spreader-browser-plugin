import fs from 'fs'
import path from 'path'
import { execFileSync } from 'child_process'
import { fileURLToPath } from 'url'

const excludedDirNames = new Set([
	'node_modules',
	'.git',
	'.svelte-kit',
	'doc',
	'images',
	'www',
	'conductor',
	'.npm-cache',
	'.tmp',
	'test-results',
	'coverage',
])

const excludedFileNames = new Set([
	'.gitignore',
	'.npmrc',
	'playwright.config.ts',
	'eslint.config.js',
	'WEB_STORE.md',
	'README.FIREFOX.md',
	'tests/config.ts',
	'package-lock.json',
	'.DS_Store',
])

/**
 * Path-based ignore check: directory patterns match whole path segments,
 * never via a bare endsWith(pattern) that leaks excluded files.
 */
export function shouldIgnore(filePath) {
	const normalized = String(filePath).replace(/\\/g, '/').replace(/^\/+/, '')
	if (!normalized) return true
	const segments = normalized.split('/')
	const dirs = segments.slice(0, -1)
	for (const dir of dirs) {
		if (
			excludedDirNames.has(dir) ||
			dir.startsWith('dist-') ||
			dir.startsWith('release-') ||
			dir.startsWith('source-firefox')
		) {
			return true
		}
	}
	const base = segments[segments.length - 1]
	if (excludedFileNames.has(normalized) || excludedFileNames.has(base)) return true
	if (base.startsWith('source-firefox-') || base.startsWith('release-')) return true
	if (base.endsWith('.zip') || base.endsWith('.log')) return true
	return false
}

const rootConfigFiles = new Set([
	'package.json',
	'bun.lockb',
	'bun.lock',
	'tsconfig.json',
	'svelte.config.js',
	'vite.config.ts',
	'vite.options.config.ts',
	'vite.scripts.config.ts',
	'.typesafe-i18n.json',
	'vitest.config.ts',
	'index.html',
])

export function isSourceArchiveFile(filePath) {
	const p = String(filePath).replace(/\\/g, '/')
	if (shouldIgnore(p)) return false
	return (
		p.startsWith('src/') ||
		p.startsWith('public/') ||
		p.startsWith('tests/') ||
		rootConfigFiles.has(p)
	)
}

export const readmeContent = `# Firefox Extension Source Code Submission

## Build Instructions

### Prerequisites
- bun >= 1.0.0
- Node.js >= 20.0.0 (required by Vite/Svelte tooling invoked through bun)
- Operating System: macOS, Windows, or Linux

### Build Steps (all commands use bun)

1. Install the exact pinned dependencies from the included lockfile:

   \`\`\`bash
   bun install --frozen-lockfile
   \`\`\`

2. Build the Firefox extension:

   \`\`\`bash
   bun run build:firefox
   \`\`\`

   The build script runs \`svelte-kit sync\` (generating \`.svelte-kit/tsconfig.json\`)
   automatically before Vite builds. If building any script target manually,
   run \`bunx svelte-kit sync\` first.

3. The unpacked Firefox extension is written to \`dist-firefox/\`
   (\`public/manifest.firefox.json\` becomes \`dist-firefox/manifest.json\`).

## Source Code Structure

- \`src/\` - Source TypeScript/Svelte files
- \`public/\` - Static assets and manifest files
- \`vite.config.ts\`, \`vite.options.config.ts\`, \`vite.scripts.config.ts\` - Build configurations
- \`package.json\`, \`bun.lockb\` - Dependencies and pinned lockfile
`

export function buildFirefoxSourceArchive(cwd = process.cwd()) {
	const readmeFile = 'README.FIREFOX.md'
	const zipFile = `source-firefox-${new Date().toISOString().split('T')[0]}.zip`
	const readmePath = path.join(cwd, readmeFile)
	const zipPath = path.join(cwd, zipFile)

	fs.writeFileSync(readmePath, readmeContent)
	try {
		const gitOutput = execFileSync(
			'git',
			['ls-files', '--cached', '--others', '--exclude-standard'],
			{
				cwd,
				encoding: 'utf8',
			},
		)
		const files = [
			...new Set(
				gitOutput
					.split('\n')
					.map((f) => f.trim())
					.filter((f) => isSourceArchiveFile(f) && fs.existsSync(path.join(cwd, f))),
			),
		].sort()
		files.push(readmeFile)

		// Always create a fresh zip: removed files must not linger in an existing archive.
		fs.rmSync(zipPath, { force: true })
		execFileSync('zip', ['-q', '-r', zipPath, ...files], { cwd, stdio: 'inherit' })
		return { zipPath, count: files.length }
	} finally {
		if (fs.existsSync(readmePath)) fs.unlinkSync(readmePath)
	}
}

const invokedAsScript =
	process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (invokedAsScript) {
	const { zipPath, count } = buildFirefoxSourceArchive(process.cwd())
	console.log(`Created ${zipPath} with ${count} files`)
}
