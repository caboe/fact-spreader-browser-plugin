import { mount } from 'svelte'
import PopupApp from './lib/ui/popup/PopupApp.svelte'
import './app.css'

const app = mount(PopupApp, {
	target: document.getElementById('app') || document.body,
})

export default app
