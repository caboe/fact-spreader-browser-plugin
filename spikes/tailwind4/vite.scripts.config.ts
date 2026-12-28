import { defineConfig } from 'vite'
import path from 'path'

const outDir = process.env.OUT_DIR || 'dist'
const entryName = process.env.SCRIPT_ENTRY || 'content'
// SPIKE_TARGET only exists to run the S6 target matrix. Default = today's script targets.
const target = (process.env.SPIKE_TARGET || 'chrome87,firefox102').split(',')

const entries: Record<string, string> = {
	content: path.resolve(__dirname, 'src/content.ts'),
	background: path.resolve(__dirname, 'src/background.ts'),
}

const entry = entries[entryName]
if (!entry) {
	throw new Error(`Unknown SCRIPT_ENTRY: ${entryName}`)
}

export default defineConfig({
	build: {
		outDir,
		emptyOutDir: false,
		target,
		rollupOptions: {
			input: { [entryName]: entry },
			output: {
				format: 'iife',
				entryFileNames: '[name].js',
			},
		},
	},
	publicDir: false,
})
