// S5 baseline: one entry only (today's shape).
import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

export default defineConfig({
	plugins: [tailwindcss(), svelte()],
	publicDir: 'public',
	build: {
		outDir: process.env.OUT_DIR || 'dist-single',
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