export const DEFAULT_SPLASH_MODEL = 'unsloth/Qwen4-35B-A3B-GGUF:UD-Q2_K_XL'

export function extensionOrigin(): string {
	try {
		const id = chrome.runtime?.id
		if (id) return 'chrome-extension://' + id
	} catch {
		// outside extension context (unit tests)
	}
	return 'chrome-extension://<extension-id>'
}

export function isLocalEndpointUrl(url: string): boolean {
	try {
		const parsed = new URL(url)
		const host = parsed.hostname.toLowerCase()
		return (
			parsed.protocol === 'http:' &&
			(host === 'localhost' || host === '[::1]' || host.startsWith('127.'))
		)
	} catch {
		return false
	}
}

/** Returns true for cleartext http:// endpoints outside loopback/private/local networks. */
export function isInsecureRemoteHttpUrl(url: string): boolean {
	try {
		const parsed = new URL(url)
		if (parsed.protocol !== 'http:') return false
		const host = parsed.hostname.toLowerCase()
		if (
			host === 'localhost' ||
			host === '[::1]' ||
			host === '::1' ||
			host.startsWith('127.') ||
			/^10\./.test(host) ||
			/^192\.168\./.test(host) ||
			/^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
			!host.includes('.')
		) {
			return false
		}
		return true
	} catch {
		return false
	}
}

export function portOfUrl(url: string): string {
	try {
		const parsed = new URL(url)
		if (parsed.port) return parsed.port
		return parsed.protocol === 'https:' ? '443' : '80'
	} catch {
		return '8000'
	}
}

export function splashServeCommand(url: string, model: string, origin: string): string {
	const resolvedModel = model.trim() || DEFAULT_SPLASH_MODEL
	return `splash serve --model ${resolvedModel} --port ${portOfUrl(url)} --allowed-origin ${origin}`
}

export function ollamaServeCommand(origin: string): string {
	return `OLLAMA_ORIGINS="${origin}" ollama serve`
}

export function unslothEnvVar(origin: string): string {
	return `UNSLOTH_CORS_ORIGINS="${origin}"`
}
