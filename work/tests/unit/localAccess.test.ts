import { describe, expect, it } from 'vitest'
import {
	DEFAULT_SPLASH_MODEL,
	extensionOrigin,
	isInsecureRemoteHttpUrl,
	isLocalEndpointUrl,
	ollamaServeCommand,
	portOfUrl,
	splashServeCommand,
	unslothEnvVar,
} from '../../src/lib/ui/options/localAccess'

describe('localAccess', () => {
	it('detects loopback HTTP endpoints only', () => {
		expect(isLocalEndpointUrl('http://localhost:8000/v1/chat/completions')).toBe(true)
		expect(isLocalEndpointUrl('http://127.0.0.1:8888/v1/chat/completions')).toBe(true)
		expect(isLocalEndpointUrl('http://[::1]:1234/v1/chat/completions')).toBe(true)
		expect(isLocalEndpointUrl('https://localhost:1234/v1/chat/completions')).toBe(false)
		expect(isLocalEndpointUrl('https://api.openai.com/v1/chat/completions')).toBe(false)
		expect(isLocalEndpointUrl('not a url')).toBe(false)
	})

	it('builds the exact Splash serve command with URL port, model and extension origin', () => {
		const origin = 'chrome-extension://koojkhdialebniamjcbagcacifelnglo'
		expect(splashServeCommand('http://localhost:8001/v1/chat/completions', '', origin)).toBe(
			'splash serve --model unsloth/Qwen4-35B-A3B-GGUF:UD-Q2_K_XL --port 8001 --allowed-origin chrome-extension://koojkhdialebniamjcbagcacifelnglo',
		)
		expect(
			splashServeCommand('http://localhost:9000/v1/chat/completions', 'org/model:q4', origin),
		).toBe('splash serve --model org/model:q4 --port 9000 --allowed-origin ' + origin)
		expect(DEFAULT_SPLASH_MODEL).toContain('unsloth/')
	})

	it('extracts ports and builds the Ollama command and origin', () => {
		expect(portOfUrl('http://localhost:8080/v1/chat/completions')).toBe('8080')
		expect(portOfUrl('http://localhost/v1/chat/completions')).toBe('80')
		expect(portOfUrl('bad')).toBe('8000')
		expect(ollamaServeCommand('chrome-extension://abc')).toBe(
			'OLLAMA_ORIGINS="chrome-extension://abc" ollama serve',
		)
		expect(unslothEnvVar('chrome-extension://abc')).toBe(
			'UNSLOTH_CORS_ORIGINS="chrome-extension://abc"',
		)
		expect(extensionOrigin()).toContain('chrome-extension://')
	})
})

describe('isInsecureRemoteHttpUrl', () => {
	it('flags cleartext public http URLs but allows localhost, private IPs and https', () => {
		expect(isInsecureRemoteHttpUrl('http://api.example.com/v1/chat/completions')).toBe(true)
		expect(isInsecureRemoteHttpUrl('http://8.8.8.8/v1')).toBe(true)
		expect(isInsecureRemoteHttpUrl('http://localhost:11434/v1')).toBe(false)
		expect(isInsecureRemoteHttpUrl('http://127.0.0.1:11434/v1')).toBe(false)
		expect(isInsecureRemoteHttpUrl('http://192.168.1.50:8080/v1')).toBe(false)
		expect(isInsecureRemoteHttpUrl('http://192.168.100.2/v1')).toBe(false)
		expect(isInsecureRemoteHttpUrl('http://172.16.0.1/v1')).toBe(false)
		expect(isInsecureRemoteHttpUrl('http://172.32.0.1/v1')).toBe(true)
		expect(isInsecureRemoteHttpUrl('https://api.example.com/v1')).toBe(false)
		expect(isInsecureRemoteHttpUrl('invalid')).toBe(false)
	})
})
