import { describe, expect, it } from 'vitest'
import { SessionStore } from '../../src/lib/storage/session'
import { MemoryStorageArea } from '../support/MemoryStorageArea'
import { KEYS } from '../../src/lib/model/schema'
import type { Draft } from '../../src/lib/model/types'

function draft(text: string): Draft {
	return {
		input: { kind: 'text', text, source: 'typed', edited: true },
		context: { enabled: false, text: '' },
		updatedAt: 1,
	}
}

describe('SessionStore consistency', () => {
	it('does not mutate the mirror when area.set fails and keeps serving after recovery', async () => {
		let failWrites = true
		const area = new MemoryStorageArea()
		const rawSet = area.set.bind(area)
		area.set = async (items) => {
			if (failWrites) throw new Error('QUOTA_EXCEEDED')
			return rawSet(items)
		}
		const store = new SessionStore(area)
		await store.load()
		await expect(store.setDraft(1, draft('a'))).rejects.toThrow('QUOTA_EXCEEDED')
		expect(store.getDraft(1)).toBeNull()

		failWrites = false
		await expect(store.setActiveRun(null)).resolves.toBeUndefined()
		await store.setDraft(1, draft('b'))
		expect(store.getDraft(1)?.input.text).toBe('b')
		expect((area.data[KEYS.drafts] as Record<string, Draft>)['1']?.input.text).toBe('b')
	})

	it('serializes lazy initial load with writes so other tabs are not wiped', async () => {
		const area = new MemoryStorageArea()
		area.data[KEYS.drafts] = { '9': draft('anderer Tab') }
		area.data[KEYS.pending] = {
			'9': [
				{
					id: 'p1',
					kind: 'text',
					createdAt: 1,
					expiresAt: 999999999999,
				},
			],
		}
		const store = new SessionStore(area) // load() intentionally not called yet
		await store.setPending(2, []) // old bug: overwrote pending with {} from emptySession
		expect(store.getPending(9)).toHaveLength(1)
		await store.setDraft(1, draft('neu'))
		expect(store.getDraft(9)?.input.text).toBe('anderer Tab')
		expect(store.getDraft(1)?.input.text).toBe('neu')
	})

	it('does not lose concurrent drafts for different tabs with storage latency', async () => {
		const area = new MemoryStorageArea()
		const rawSet = area.set.bind(area)
		area.set = async (items) => {
			await new Promise((r) => setTimeout(r, 5))
			return rawSet(items)
		}
		const store = new SessionStore(area)
		await store.load()
		await Promise.all([store.setDraft(1, draft('eins')), store.setDraft(2, draft('zwei'))])
		expect(store.getDraft(1)?.input.text).toBe('eins')
		expect(store.getDraft(2)?.input.text).toBe('zwei')
		const persisted = (await area.get(KEYS.drafts))[KEYS.drafts] as Record<string, Draft>
		expect(persisted['1']?.input.text).toBe('eins')
		expect(persisted['2']?.input.text).toBe('zwei')
	})
})
