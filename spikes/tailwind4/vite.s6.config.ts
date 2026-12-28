// S6 probe config: single UI entry with switchable build.target / build.cssTarget
import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

const outDir = process.env.OUT_DIR || 'dist-s6'
const target = (process.env.SPIKE_TARGET || 'chrome87,firefox102').split(',')
const cssTarget = process.env.SPIKE_CSS_TARGET ? process.env.SPIKE_CSS_TARGET.split(',') : undefined

export default defineConfig({
	plugins: [tailwindcss(), svelte()],
	publicDir: 'public',
	build: {
		outDir,
		target,
		cssTarget,
		cssCodeSplit: true,
		rollupOptions: {
			input: { popup: path.resolve(import.meta.dirname, 'src/popup.ts') },
			output: {
				entryFileNames: '[name].js',
				chunkFileNames: '[name].js',
				assetFileNames: '[name][extname]',
			},
		},
	},
})