import { defineConfig } from 'vite'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

const outDir = process.env.OUT_DIR || 'dist-chrome'

// Second UI pass: the options tab needs its own options.css/options.js names.
// public/ is copied by the popup pass, so this pass must not empty the out dir.
export default defineConfig({
	plugins: [tailwindcss(), svelte()],
	publicDir: false,
	build: {
		outDir,
		emptyOutDir: false,
		cssCodeSplit: true,
		rollupOptions: {
			input: {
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
