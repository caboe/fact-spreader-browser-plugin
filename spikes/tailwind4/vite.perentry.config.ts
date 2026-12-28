// S5 variant E
import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

export default defineConfig({
	plugins: [tailwindcss(), svelte()],
	publicDir: 'public',
	build: {
		outDir: process.env.OUT_DIR || 'dist-perentry',
		cssCodeSplit: true,
		rollupOptions: {
			input: {
				popup: path.resolve(import.meta.dirname, 'src/perentry/popup.ts'),
				options: path.resolve(import.meta.dirname, 'src/perentry/options.ts'),
			},
			output: {
				entryFileNames: '[name].js',
				chunkFileNames: '[name].js',
				assetFileNames: '[name][extname]',
			},
		},
	},
})