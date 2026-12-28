// S5 variant B: two entries, cssCodeSplit: false.
import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

export default defineConfig({
	plugins: [tailwindcss(), svelte()],
	publicDir: 'public',
	build: {
		outDir: process.env.OUT_DIR || 'dist-nosplit',
		cssCodeSplit: false,
		rollupOptions: {
			input: {
				popup: path.resolve(import.meta.dirname, 'src/popup.ts'),
				options: path.resolve(import.meta.dirname, 'src/options.ts'),
			},
			output: {
				entryFileNames: '[name].js',
				chunkFileNames: '[name].js',
				assetFileNames: '[name][extname]',
			},
		},
	},
})