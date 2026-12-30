/**
 * Deep-copies plain objects and arrays into fresh, non-proxied values.
 *
 * Svelte 5 `$state` wraps nested objects and arrays in Proxies. Chrome's
 * messaging and storage APIs serialize via JSON (which ignores Proxies), but
 * Firefox uses structuredClone for both `runtime.sendMessage` and
 * `storage.*.set` and throws "Proxy object could not be cloned".
 * Non-plain values (primitives, Blobs, Dates) are returned as-is.
 */
export function toPlainValue<T>(value: T): T {
	if (Array.isArray(value)) {
		return value.map((item) => toPlainValue(item)) as T
	}
	if (value !== null && typeof value === 'object') {
		const proto = Object.getPrototypeOf(value)
		if (proto === Object.prototype || proto === null) {
			const out: Record<string, unknown> = {}
			for (const [key, entry] of Object.entries(value)) {
				out[key] = toPlainValue(entry)
			}
			return out as T
		}
	}
	return value
}
