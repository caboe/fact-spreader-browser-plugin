import type { Draft, FsActiveRun, FsDrafts, FsPending, PendingCapture } from '../model/types'
import type { StorageAreaLike } from './local'
import { KEYS, isDraft, isFsActiveRun, isFsDrafts, isFsPending } from '../model/schema'

export interface SessionState {
	drafts: FsDrafts
	activeRun: FsActiveRun
	pending: FsPending
}

export function emptySession(): SessionState {
	return { drafts: {}, activeRun: null, pending: {} }
}

/**
 * In-memory mirror plus chrome.storage.session persistence for the three
 * session keys. Writes are serialized; the mirror only advances after area.set
 * has succeeded, and never lazily drops persisted state before load().
 */
export class SessionStore {
	state: SessionState = emptySession()
	private loaded = false
	private writeQueue: Promise<void> = Promise.resolve()

	constructor(private readonly area: StorageAreaLike) {}

	async load(): Promise<void> {
		const raw = await this.area.get([KEYS.drafts, KEYS.activeRun, KEYS.pending])
		this.state = {
			drafts: isFsDrafts(raw[KEYS.drafts]) ? (raw[KEYS.drafts] as FsDrafts) : {},
			activeRun: isFsActiveRun(raw[KEYS.activeRun]) ? (raw[KEYS.activeRun] as FsActiveRun) : null,
			pending: isFsPending(raw[KEYS.pending]) ? (raw[KEYS.pending] as FsPending) : {},
		}
		this.loaded = true
	}

	private enqueue<T>(op: () => Promise<T>): Promise<T> {
		const run = this.writeQueue.then(async () => {
			// Serialize lazy initial load with writes so writes never race a full reload.
			if (!this.loaded) await this.load()
			return op()
		})
		this.writeQueue = run.then(
			() => undefined,
			() => undefined,
		)
		return run
	}

	getDraft(tabId: number): Draft | null {
		return this.state.drafts[String(tabId)] ?? null
	}

	getPending(tabId: number): PendingCapture[] {
		return this.state.pending[String(tabId)] ?? []
	}

	setDraft(tabId: number, draft: Draft): Promise<void> {
		return this.enqueue(async () => {
			const drafts = { ...this.state.drafts, [String(tabId)]: draft }
			await this.area.set({ [KEYS.drafts]: drafts })
			this.state = { ...this.state, drafts }
		})
	}

	removeDraft(tabId: number): Promise<void> {
		return this.enqueue(async () => {
			if (this.state.drafts[String(tabId)] === undefined) return
			const drafts = { ...this.state.drafts }
			delete drafts[String(tabId)]
			await this.area.set({ [KEYS.drafts]: drafts })
			this.state = { ...this.state, drafts }
		})
	}

	setPending(tabId: number, pending: PendingCapture[]): Promise<void> {
		return this.enqueue(async () => {
			const next = { ...this.state.pending }
			if (pending.length === 0) delete next[String(tabId)]
			else next[String(tabId)] = pending
			await this.area.set({ [KEYS.pending]: next })
			this.state = { ...this.state, pending: next }
		})
	}

	setActiveRun(activeRun: FsActiveRun): Promise<void> {
		return this.enqueue(async () => {
			await this.area.set({ [KEYS.activeRun]: activeRun })
			this.state = { ...this.state, activeRun }
		})
	}

	clearAll(): Promise<void> {
		return this.enqueue(async () => {
			const next = emptySession()
			await this.area.set({
				[KEYS.drafts]: next.drafts,
				[KEYS.activeRun]: null,
				[KEYS.pending]: next.pending,
			})
			this.state = next
		})
	}
}

export { isDraft }
