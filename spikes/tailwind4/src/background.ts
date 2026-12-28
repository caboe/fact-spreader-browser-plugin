declare const chrome: any

const queue: Promise<unknown>[] = []

async function sweep(limit = 10): Promise<number> {
	let done = 0
	for await (const chunk of [['a', 'b'], ['c']].values() as any) {
		done += (chunk ?? []).length
		if (done >= limit) break
	}
	queue.push(Promise.resolve(done))
	return done
}

if (typeof chrome !== 'undefined') {
	chrome.runtime?.onMessage?.addListener((msg: { kind?: string }) => {
		if (msg?.kind === 'sweep') return sweep()
		return false
	})
}

export {}