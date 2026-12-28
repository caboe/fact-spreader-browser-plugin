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
 * session keys. Every write goes through here, so the mirror never drifts.
 */
export class SessionStore {
	state: SessionState = emptySession()

	constructor(private readonly area: StorageAreaLike) {}

	async load(): Promise<void> {
		const raw = await this.area.get([KEYS.drafts, KEYS.activeRun, KEYS.pending])
		this.state = {
			drafts: isFsDrafts(raw[KEYS.drafts]) ? (raw[KEYS.drafts] as FsDrafts) : {},
			activeRun: isFsActiveRun(raw[KEYS.activeRun]) ? (raw[KEYS.activeRun] as FsActiveRun) : null,
			pending: isFsPending(raw[KEYS.pending]) ? (raw[KEYS.pending] as FsPending) : {},
		}
	}

	getDraft(tabId: number): Draft | null {
		return this.state.drafts[String(tabId)] ?? null
	}

	getPending(tabId: number): PendingCapture[] {
		return this.state.pending[String(tabId)] ?? []
	}

	async setDraft(tabId: number, draft: Draft): Promise<void> {
		this.state.drafts = { ...this.state.drafts, [String(tabId)]: draft }
		await this.area.set({ [KEYS.drafts]: this.state.drafts })
	}

	async removeDraft(tabId: number): Promise<void> {
		if (this.state.drafts[String(tabId)] === undefined) return
		const copy = { ...this.state.drafts }
		delete copy[String(tabId)]
		this.state.drafts = copy
		await this.area.set({ [KEYS.drafts]: this.state.drafts })
	}

	async setPending(tabId: number, pending: PendingCapture[]): Promise<void> {
		const copy = { ...this.state.pending }
		if (pending.length === 0) delete copy[String(tabId)]
		else copy[String(tabId)] = pending
		this.state.pending = copy
		await this.area.set({ [KEYS.pending]: this.state.pending })
	}

	async setActiveRun(activeRun: FsActiveRun): Promise<void> {
		this.state.activeRun = activeRun
		await this.area.set({ [KEYS.activeRun]: activeRun })
	}

	async clearAll(): Promise<void> {
		this.state = emptySession()
		await this.area.set({
			[KEYS.drafts]: {},
			[KEYS.activeRun]: null,
			[KEYS.pending]: {},
		})
	}
}

export { isDraft }
