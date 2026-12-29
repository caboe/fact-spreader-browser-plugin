export class MemoryStorageArea {
	data: Record<string, unknown>
	latencyMs = 0

	constructor(initial: Record<string, unknown> = {}, latencyMs = 0) {
		this.data = initial
		this.latencyMs = latencyMs
	}

	private async delay(): Promise<void> {
		if (this.latencyMs > 0) await new Promise((r) => setTimeout(r, this.latencyMs))
	}

	async get(keys?: string | string[] | null): Promise<Record<string, unknown>> {
		await this.delay()
		if (keys === undefined || keys === null) return { ...this.data }
		if (typeof keys === 'string') return keys in this.data ? { [keys]: this.data[keys] } : {}
		const out: Record<string, unknown> = {}
		for (const key of keys) if (key in this.data) out[key] = this.data[key]
		return out
	}

	async set(items: Record<string, unknown>): Promise<void> {
		await this.delay()
		Object.assign(this.data, items)
	}

	async remove(keys: string | string[]): Promise<void> {
		await this.delay()
		for (const key of Array.isArray(keys) ? keys : [keys]) delete this.data[key]
	}

	clone(): Record<string, unknown> {
		return JSON.parse(JSON.stringify(this.data)) as Record<string, unknown>
	}
}
