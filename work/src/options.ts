import { mount } from 'svelte'
import OptionsApp from './lib/ui/options/OptionsApp.svelte'
import { initLocaleSync } from './lib/ui/i18n'
import './app.css'

function start(): void {
	mount(OptionsApp, {
		target: document.getElementById('app') || document.body,
	})
}

void initLocaleSync().then(start, start)
