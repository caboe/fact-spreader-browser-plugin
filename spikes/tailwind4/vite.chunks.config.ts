// S5 variant C: two entries, shared chunk plus shared CSS named deterministically (Vite 8 / Rolldown).
import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

const cssName = (asset: { names?: string[] }) => {
	const first = asset.names && asset.names.length > 0 ? asset.names[0] : ''
	return first.endsWith('.css') ? 'app.css' : '[name][extname]'
}

export default defineConfig({
	plugins: [tailwindcss(), svelte()],
	publicDir: 'public',
	build: {
		outDir: process.env.OUT_DIR || 'dist-chunks',
		cssCodeSplit: true,
		rollupOptions: {
			input: {
				popup: path.resolve(import.meta.dirname, 'src/popup.ts'),
				options: path.resolve(import.meta.dirname, 'src/options.ts'),
			},
			output: {
				entryFileNames: '[name].js',
				chunkFileNames: '[name].js',
				assetFileNames: cssName,
				advancedChunks: {
					groups: [{ name: 'shared', test: /node_modules|app[.]css$/ }],
				},
			},
		},
	},
})