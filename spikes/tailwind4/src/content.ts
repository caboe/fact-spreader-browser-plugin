// S6 probe for the iife script pass: syntax and builtins a low target must downlevel.
declare const chrome: any

const settings: { model?: string } = { model: undefined }

class Runner {
	#count = 0
	static {
		Runner.prototype.tag = 'runner'
	}
	next(): number {
		this.#count ??= 0
		this.#count++
		return this.#count
	}
}

const label = settings?.model ?? 'default'
const el = document.querySelector<HTMLElement>('.fact-check')
if (el && typeof chrome !== 'undefined') {
	el.dataset.model = label
	el.dataset.run = String(new Runner().next())
	el.replaceChildren(...[label])
}

export {}