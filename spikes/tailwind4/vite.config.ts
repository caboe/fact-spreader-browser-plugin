import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

const outDir = process.env.OUT_DIR || 'dist'
// SPIKE_TARGET / SPIKE_CSS_TARGET only exist to run the S6 target matrix.
const target = process.env.SPIKE_TARGET ? process.env.SPIKE_TARGET.split(',') : undefined
const cssTarget = process.env.SPIKE_CSS_TARGET ? process.env.SPIKE_CSS_TARGET.split(',') : undefined

export default defineConfig({
	plugins: [tailwindcss(), svelte()],
	publicDir: 'public',
	build: {
		outDir,
		cssCodeSplit: true,
		...(target ? { target } : {}),
		...(cssTarget ? { cssTarget } : {}),
		rollupOptions: {
			input: {
				popup: path.resolve(__dirname, 'src/popup.ts'),
				options: path.resolve(__dirname, 'src/options.ts'),
			},
			output: {
				entryFileNames: '[name].js',
				chunkFileNames: '[name].js',
				assetFileNames: '[name][extname]',
			},
		},
	},
})
