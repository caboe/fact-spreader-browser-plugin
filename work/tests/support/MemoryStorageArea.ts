export class MemoryStorageArea {
	data: Record<string, unknown>

	constructor(initial: Record<string, unknown> = {}) {
		this.data = initial
	}

	async get(keys?: string | string[] | null): Promise<Record<string, unknown>> {
		if (keys === undefined || keys === null) return { ...this.data }
		if (typeof keys === 'string') return keys in this.data ? { [keys]: this.data[keys] } : {}
		const out: Record<string, unknown> = {}
		for (const key of keys) if (key in this.data) out[key] = this.data[key]
		return out
	}

	async set(items: Record<string, unknown>): Promise<void> {
		Object.assign(this.data, items)
	}

	async remove(keys: string | string[]): Promise<void> {
		for (const key of Array.isArray(keys) ? keys : [keys]) delete this.data[key]
	}

	clone(): Record<string, unknown> {
		return JSON.parse(JSON.stringify(this.data)) as Record<string, unknown>
	}
}
