import { mount } from 'svelte'
import OptionsApp from './lib/ui/options/OptionsApp.svelte'
import './app.css'

const app = mount(OptionsApp, {
	target: document.getElementById('app') || document.body,
})

export default app
