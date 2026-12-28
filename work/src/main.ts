import { mount } from 'svelte'
import PopupApp from './lib/ui/popup/PopupApp.svelte'
import { initLocaleSync } from './lib/ui/i18n'
import './app.css'

function start(): void {
	mount(PopupApp, {
		target: document.getElementById('app') || document.body,
	})
}

void initLocaleSync().then(start, start)
