import { describe, expect, it } from 'vitest'
import { migrate, buildMigration } from '../../src/lib/model/migrate'
import { KEYS, SCHEMA_VERSION } from '../../src/lib/model/schema'
import { MemoryStorageArea } from '../support/MemoryStorageArea'
import { basicRoles } from '../../src/lib/prompt/roleTemplate'
import type {
	FsDefaults,
	FsEndpoints,
	FsRagEndpoints,
	FsRoles,
	FsUi,
} from '../../src/lib/model/types'

function oldData(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		unifiedState: JSON.stringify({
			selectedRole: 'custom-1',
			hasSeenIntroduction: false,
			selectedContent: { kind: 'text', text: 'geheimer Inhalt' },
			result: 'alte Antwort',
			contextEnabled: true,
			contextText: 'alte Notiz',
			selectedRagEndpoints: ['Wissen', 'fehlt'],
			useRag: true,
		}),
		endpoints: JSON.stringify({
			selected: {
				title: 'OpenRouter',
				url: 'https://openrouter.ai/api/v1/chat/completions',
				apiKey: 'sk-old',
				model: 'm1',
				canProcessImages: true,
			},
			list: [
				{
					title: 'OpenRouter',
					url: 'https://openrouter.ai/api/v1/chat/completions',
					apiKey: 'sk-old',
					model: 'm1',
					canProcessImages: true,
				},
				{
					title: 'Claude',
					url: 'https://api.anthropic.com/v1/messages',
					apiKey: 'k2',
					model: 'claude',
					canProcessImages: false,
					apiType: 'anthropic',
					rolePlacement: 'inline',
				},
			],
			lastUsed: 'Claude',
		}),
		apiRequest: JSON.stringify({
			range: 999,
			state: 'FINISHED',
			rolePlacement: 'system',
			showAiHint: true,
		}),
		modelParams: JSON.stringify({
			temperature: { value: 0.3, enabled: true },
			top_p: { value: 0.8, enabled: false },
			frequency_penalty: { value: 0, enabled: true },
			presence_penalty: { value: 0.2, enabled: true },
		}),
		customRoles: JSON.stringify({
			customRoles: [
				{ id: 'custom-1', role: 'eigene Rolle' },
				{ id: 'scientist', role: 'überschrieben' },
			],
		}),
		ragEndpoints: JSON.stringify({
			list: [
				{
					title: 'Wissen',
					url: 'http://localhost:8000/rag/query',
					apiKey: '',
					mode: 'hybrid',
					top_k: 5,
				},
			],
		}),
		hasSeenIntroduction: 'false',
		popupState: '"DEFAULT"',
		factCheckExtensionTheme: '"dark"',
		pendingContextMenuText: JSON.stringify({ old: true }),
		...overrides,
	}
}

describe('migration 5 -> 6', () => {
	it('maps old keys and keeps old keys as fallback', async () => {
		const area = new MemoryStorageArea(oldData())
		const result = await migrate(area, 1000)
		expect(result.migrated).toBe(true)
		const endpoints = area.data[KEYS.endpoints] as FsEndpoints
		expect(endpoints.list).toHaveLength(2)
		expect(endpoints.list[0].id).toBeTruthy()
		expect(endpoints.list[0].apiType).toBe('openai')
		expect(endpoints.list[0].rolePlacement).toBe('system')
		expect(endpoints.list[0].canProcessVideo).toBe(false)
		expect(endpoints.list[0].models).toBeNull()
		expect(endpoints.list[0].modelMode).toBe('manual')
		expect(endpoints.list[1].apiType).toBe('anthropic')
		expect(endpoints.list[1].rolePlacement).toBe('inline')
		expect(endpoints.selectedId).toBe(endpoints.list[0].id)
		expect(endpoints.lastUsedId).toBe(endpoints.list[1].id)

		const roles = area.data[KEYS.roles] as FsRoles
		expect(roles.custom).toEqual([{ id: 'custom-1', role: 'eigene Rolle' }])
		expect(roles.overrides).toEqual({ scientist: 'überschrieben' })

		const defaults = area.data[KEYS.defaults] as FsDefaults
		expect(defaults.roleId).toBe('custom-1')
		expect(defaults.wordCount).toBe(500)
		expect(defaults.sampling.temperature).toEqual({ value: 0.3, enabled: true })
		expect(defaults.sampling.top_p.enabled).toBe(false)
		const rag = area.data[KEYS.ragEndpoints] as FsRagEndpoints
		expect(rag.list).toHaveLength(1)
		expect(defaults.ragEndpointIds).toEqual([rag.list[0].id])
		expect((area.data[KEYS.ui] as FsUi).hasSeenIntroduction).toBe(false)
		expect((area.data[KEYS.meta] as { schemaVersion: number }).schemaVersion).toBe(SCHEMA_VERSION)
		expect((area.data[KEYS.meta] as { migratedFrom: number }).migratedFrom).toBe(5)
		expect(area.data.pendingContextMenuText).toBeDefined()
		expect(area.data.unifiedState).toBeDefined()
		expect(area.data.popupState).toBeDefined()
		expect(area.data.factCheckExtensionTheme).toBeDefined()
	})

	it('is idempotent', async () => {
		const area = new MemoryStorageArea(oldData())
		await migrate(area, 1000)
		const after = area.clone()
		const again = await migrate(area, 2000)
		expect(again.migrated).toBe(false)
		expect(area.clone()).toEqual(after)
	})

	it('first install writes defaults with migratedFrom null', async () => {
		const area = new MemoryStorageArea()
		await migrate(area, 42)
		expect(area.data[KEYS.meta]).toEqual({ schemaVersion: 6, migratedFrom: null, migratedAt: 42 })
		expect((area.data[KEYS.endpoints] as FsEndpoints).list).toEqual([])
		expect((area.data[KEYS.defaults] as FsDefaults).roleId).toBe(basicRoles[0].id)
		expect(area.data.unifiedState).toBeUndefined()
	})

	it('decodes object values as well as JSON strings', async () => {
		const data = oldData()
		data.endpoints = JSON.parse(String(data.endpoints))
		const area = new MemoryStorageArea(data)
		await migrate(area, 5)
		expect((area.data[KEYS.endpoints] as FsEndpoints).list).toHaveLength(2)
	})

	it('skips broken JSON with a warning and never repeats contents', async () => {
		const data = oldData({ unifiedState: '{kaputt geheimer Inhalt', endpoints: '{auch kaputt' })
		const area = new MemoryStorageArea(data)
		const result = await migrate(area, 7)
		expect(result.migrated).toBe(true)
		expect(result.warnings.join(' ')).toContain('unifiedState')
		expect(result.warnings.join(' ')).not.toContain('geheimer Inhalt')
		expect((area.data[KEYS.endpoints] as FsEndpoints).list).toEqual([])
	})

	it('takes hasSeenIntroduction true from either copy and falls back for unknown roles', async () => {
		const data = oldData({ hasSeenIntroduction: 'true' })
		const unified = JSON.parse(String(data.unifiedState))
		unified.selectedRole = 'gibt-es-nicht'
		data.unifiedState = unified
		const area = new MemoryStorageArea(data)
		await migrate(area, 8)
		expect((area.data[KEYS.ui] as FsUi).hasSeenIntroduction).toBe(true)
		expect((area.data[KEYS.defaults] as FsDefaults).roleId).toBe(basicRoles[0].id)
	})

	it('buildMigration returns all five settings plus meta', () => {
		const out = buildMigration(oldData(), 1)
		expect(Object.keys(out.writes)).toContain(KEYS.endpoints)
		expect(Object.keys(out.writes)).toContain(KEYS.roles)
	})
})
