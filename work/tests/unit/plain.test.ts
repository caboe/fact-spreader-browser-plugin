import { afterEach, describe, expect, it, vi } from 'vitest'
import { toPlainValue } from '../../src/lib/plain'
import { chromeLocalArea, chromeSessionArea } from '../../src/lib/storage/local'

/** Simulates Svelte 5 $state deep proxies. */
function deepProxy<T>(value: T): T {
	if (Array.isArray(value)) {
		return new Proxy(
			value.map((item) => deepProxy(item)),
			{},
		) as T
	}
	if (value !== null && typeof value === 'object') {
		const target: Record<string, unknown> = {}
		for (const [key, entry] of Object.entries(value)) target[key] = deepProxy(entry)
		return new Proxy(target, {}) as T
	}
	return value
}

describe('toPlainValue', () => {
	it('unwraps nested proxy objects and arrays into structured-cloneable plain data', () => {
		const proxied = deepProxy({
			selectedId: 'b',
			list: [
				{ id: 'a', title: 'First', nested: { tags: ['x', 'y'] } },
				{ id: 'b', title: 'Second', models: { list: ['m1'], fetchedAt: 1 } },
			],
		})
		expect(() => structuredClone(proxied)).toThrow()

		const plain = toPlainValue(proxied)
		expect(plain).toEqual(proxied)
		expect(plain.list).not.toBe(proxied.list)
		expect(plain.list[1].models).not.toBe(proxied.list[1].models)
		expect(() => structuredClone(plain)).not.toThrow()
	})

	it('preserves undefined fields, null and non-plain objects', () => {
		const blob = new Blob(['hi'])
		const plain = toPlainValue({ a: undefined, b: null, blob })
		expect('a' in plain && plain.a === undefined).toBe(true)
		expect(plain.b).toBeNull()
		expect(plain.blob).toBe(blob)
	})

	afterEach(() => {
		vi.unstubAllGlobals()
	})

	it('sanitizes storage.local and storage.session writes for Firefox', async () => {
		const stored: unknown[] = []
		vi.stubGlobal('chrome', {
			storage: {
				local: {
					set: async (items: unknown) => {
						stored.push(structuredClone(items))
					},
				},
				session: {
					set: async (items: unknown) => {
						stored.push(structuredClone(items))
					},
				},
			},
		})

		await chromeLocalArea().set({ endpoints: deepProxy({ list: [{ id: 'x' }] }) })
		await chromeSessionArea().set({ drafts: deepProxy({ '1': { text: 'hi' } }) })

		expect(stored).toEqual([
			{ endpoints: { list: [{ id: 'x' }] } },
			{ drafts: { '1': { text: 'hi' } } },
		])
	})
})
