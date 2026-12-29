import type {
	Endpoint,
	FsDefaults,
	FsEndpoints,
	FsMeta,
	FsRagEndpoints,
	FsRoles,
	FsUi,
	RagEndpoint,
	RagMode,
	Role,
	Sampling,
} from './types'
import {
	DEFAULT_ROLE_ID,
	KEYS,
	OLD_KEYS,
	SCHEMA_VERSION,
	clampWordCount,
	defaultDefaults,
	defaultEndpoints,
	defaultRagEndpoints,
	defaultRoles,
	defaultSampling,
	defaultUi,
	isFsMeta,
	isRecord,
	newId,
} from './schema'
import { basicRoles } from '../prompt/roleTemplate'

export interface StorageLike {
	get(keys?: string | string[] | null): Promise<Record<string, unknown>>
	set(items: Record<string, unknown>): Promise<void>
}

export interface MigrationOutcome {
	migrated: boolean
	warnings: string[]
}

const RAG_MODES: RagMode[] = ['local', 'global', 'hybrid', 'naive', 'mix']

function decode(raw: unknown, key: string, warnings: string[]): unknown {
	if (typeof raw !== 'string') return raw
	try {
		return JSON.parse(raw)
	} catch {
		// Never include the value: it may contain user content or a key.
		warnings.push('Alter Eintrag ' + key + ' ist kein gültiges JSON und wird übersprungen.')
		return undefined
	}
}

function asRecord(value: unknown): Record<string, unknown> {
	return isRecord(value) ? value : {}
}

function asList(value: unknown): unknown[] {
	return Array.isArray(value) ? value : []
}

function text(value: unknown): string {
	return typeof value === 'string' ? value : ''
}

export function buildMigration(
	data: Record<string, unknown>,
	now: number,
): { writes: Record<string, unknown>; warnings: string[] } {
	const warnings: string[] = []
	const old = (key: (typeof OLD_KEYS)[number]) => decode(data[key], key, warnings)

	const oldEndpoints = asRecord(old('endpoints'))
	const rawEndpointList = asList(oldEndpoints.list)
	const list: Endpoint[] = []
	for (const raw of rawEndpointList) {
		if (!isRecord(raw)) {
			warnings.push('Ein Endpunkt-Eintrag ist unlesbar und wird übersprungen.')
			continue
		}
		const apiType = raw.apiType === 'anthropic' ? 'anthropic' : 'openai'
		list.push({
			id: newId(),
			title: text(raw.title),
			url: text(raw.url),
			apiKey: text(raw.apiKey),
			model: text(raw.model),
			models: null,
			modelMode: 'manual',
			canProcessImages: raw.canProcessImages === true,
			canProcessVideo: false,
			rolePlacement: raw.rolePlacement === 'inline' ? 'inline' : 'system',
			apiType,
		})
	}

	const idByTitle = new Map<string, string>()
	for (const endpoint of list) {
		if (!idByTitle.has(endpoint.title)) idByTitle.set(endpoint.title, endpoint.id)
	}

	const selectedTitle = isRecord(oldEndpoints.selected) ? text(oldEndpoints.selected.title) : ''
	const selectedId = selectedTitle ? (idByTitle.get(selectedTitle) ?? null) : null
	const lastUsedTitle = text(oldEndpoints.lastUsed)
	const lastUsedId = lastUsedTitle ? (idByTitle.get(lastUsedTitle) ?? null) : null

	const oldCustom = asRecord(old('customRoles'))
	const customRolesRaw = asList(oldCustom.customRoles)
	const overrides: Record<string, string> = {}
	const custom: Role[] = []
	const builtinIds = new Set(basicRoles.map((role) => role.id))
	for (const raw of customRolesRaw) {
		if (!isRecord(raw)) continue
		const id = text(raw.id) || text(raw.name)
		const role = text(raw.role)
		if (!id || !role) continue
		if (builtinIds.has(id)) {
			overrides[id] = role
		} else if (!custom.some((entry) => entry.id === id)) {
			custom.push({ id, role })
		}
	}

	const unified = asRecord(old('unifiedState'))
	const selectedRole = text(unified.selectedRole)
	const knownRoleIds = new Set([
		...basicRoles.map((role) => role.id),
		...custom.map((role) => role.id),
	])
	const roleId = knownRoleIds.has(selectedRole) ? selectedRole : DEFAULT_ROLE_ID

	const oldApiRequest = asRecord(old('apiRequest'))
	const wordCount = clampWordCount(oldApiRequest.range)

	const oldParams = asRecord(old('modelParams'))
	const sampling: Sampling = defaultSampling()
	for (const key of ['temperature', 'top_p', 'frequency_penalty', 'presence_penalty'] as const) {
		const raw = oldParams[key]
		if (isRecord(raw) && typeof raw.value === 'number' && typeof raw.enabled === 'boolean') {
			sampling[key] = { value: raw.value, enabled: raw.enabled }
		}
	}

	const oldRag = asRecord(old('ragEndpoints'))
	const ragList: RagEndpoint[] = []
	const ragIdByTitle = new Map<string, string>()
	for (const raw of asList(oldRag.list)) {
		if (!isRecord(raw)) continue
		const title = text(raw.title)
		const mode = RAG_MODES.includes(raw.mode as RagMode) ? (raw.mode as RagMode) : 'hybrid'
		const entry: RagEndpoint = {
			id: newId(),
			title,
			url: text(raw.url),
			apiKey: text(raw.apiKey),
			mode,
			top_k: typeof raw.top_k === 'number' && Number.isFinite(raw.top_k) ? raw.top_k : 5,
		}
		ragList.push(entry)
		if (!ragIdByTitle.has(title)) ragIdByTitle.set(title, entry.id)
	}

	const ragIds = asList(unified.selectedRagEndpoints)
		.map((entry) => (typeof entry === 'string' ? ragIdByTitle.get(entry) : undefined))
		.filter((entry): entry is string => Boolean(entry))

	const seenTop = decode(data.hasSeenIntroduction, 'hasSeenIntroduction', warnings) === true
	const ui: FsUi = {
		hasSeenIntroduction: seenTop || unified.hasSeenIntroduction === true,
	}
	const endpoints: FsEndpoints = { selectedId, list, lastUsedId }
	const roles: FsRoles = { custom, overrides }
	const ragEndpoints: FsRagEndpoints = { list: ragList }
	const defaults: FsDefaults = {
		roleId,
		wordCount,
		sampling,
		useRag: unified.useRag !== false,
		ragEndpointIds: ragIds,
	}
	const meta: FsMeta = {
		schemaVersion: SCHEMA_VERSION,
		migratedFrom: typeof data['fs:meta'] !== 'undefined' ? 5 : 5,
		migratedAt: now,
	}

	return {
		warnings,
		writes: {
			[KEYS.endpoints]: endpoints,
			[KEYS.roles]: roles,
			[KEYS.defaults]: defaults,
			[KEYS.ragEndpoints]: ragEndpoints,
			[KEYS.ui]: ui,
			[KEYS.meta]: meta,
		},
	}
}

/**
 * Runs the schema 5 to 6 migration at background start. Idempotent: a schema 6
 * meta stops the migration before any read of the old data is acted upon.
 * Old keys are never removed; they stay as fallback for the previous version.
 */
export async function migrate(
	area: StorageLike,
	now: number = Date.now(),
): Promise<MigrationOutcome> {
	const current = await area.get(KEYS.meta)
	const existing = current[KEYS.meta]
	if (isFsMeta(existing) && existing.schemaVersion >= SCHEMA_VERSION) {
		return { migrated: false, warnings: [] }
	}
	const keys: string[] = [...OLD_KEYS, KEYS.meta]
	const data = await area.get(keys)
	const hasOld = OLD_KEYS.some((key) => typeof data[key] !== 'undefined')
	const rawMeta = data[KEYS.meta]
	const previousSchema = isFsMeta(rawMeta) ? rawMeta.schemaVersion : null

	if (!hasOld) {
		// First install: no old data, just write the schema 6 defaults.
		await area.set({
			[KEYS.endpoints]: defaultEndpoints(),
			[KEYS.roles]: defaultRoles(),
			[KEYS.defaults]: defaultDefaults(),
			[KEYS.ragEndpoints]: defaultRagEndpoints(),
			[KEYS.ui]: defaultUi(),
			[KEYS.meta]: {
				schemaVersion: SCHEMA_VERSION,
				migratedFrom: null,
				migratedAt: now,
			} satisfies FsMeta,
		})
		return { migrated: true, warnings: [] }
	}

	const result = buildMigration(data, now)
	const meta = result.writes[KEYS.meta] as FsMeta
	meta.migratedFrom = previousSchema ?? 5
	await area.set(result.writes)
	return { migrated: true, warnings: result.warnings }
}
