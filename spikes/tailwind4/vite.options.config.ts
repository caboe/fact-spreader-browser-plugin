// S5 variant F: second pass, options entry only, appended into the same outDir
import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

const outDir = process.env.OUT_DIR || 'dist'
// SPIKE_TARGET / SPIKE_CSS_TARGET only exist for the S6 target matrix.
const target = (process.env.SPIKE_TARGET || 'chrome87,firefox102').split(',')
const cssTarget = process.env.SPIKE_CSS_TARGET ? process.env.SPIKE_CSS_TARGET.split(',') : undefined

export default defineConfig({
	plugins: [tailwindcss(), svelte()],
	publicDir: false,
	build: {
		outDir,
		emptyOutDir: false,
		target,
		cssTarget,
		cssCodeSplit: true,
		rollupOptions: {
			input: { options: path.resolve(import.meta.dirname, 'src/options.ts') },
			output: {
				entryFileNames: '[name].js',
				chunkFileNames: '[name].js',
				assetFileNames: '[name][extname]',
			},
		},
	},
})