import type { Settings } from '../model/types'
import { toPlainValue } from '../plain'
import type { LocalKey, SessionKey } from '../model/schema'
import {
	KEYS,
	defaultDefaults,
	defaultUi,
	isFsDefaults,
	isFsEndpoints,
	isFsRagEndpoints,
	isFsRoles,
	isFsUi,
	isValidSettingsValue,
} from '../model/schema'

export interface StorageAreaLike {
	get(keys?: string | string[] | null): Promise<Record<string, unknown>>
	set(items: Record<string, unknown>): Promise<void>
	remove?(keys: string | string[]): Promise<void>
}

export interface SettingsUpdateResult {
	ok: boolean
	detail?: string
}

export function chromeLocalArea(): StorageAreaLike {
	return {
		get: (keys) => chrome.storage.local.get(keys as string | string[] | null),
		set: (items) => chrome.storage.local.set(toPlainValue(items)),
		remove: (keys) => chrome.storage.local.remove(keys),
	}
}

export function chromeSessionArea(): StorageAreaLike {
	return {
		get: (keys) => chrome.storage.session.get(keys as string | string[] | null),
		set: (items) => chrome.storage.session.set(toPlainValue(items)),
		remove: (keys) => chrome.storage.session.remove(keys),
	}
}

/** Reads the five settings keys and validates each. Invalid values fall back to defaults. */
export async function readSettings(area: StorageAreaLike): Promise<{
	settings: Settings
	invalid: LocalKey[]
}> {
	const raw = await area.get([
		KEYS.endpoints,
		KEYS.roles,
		KEYS.defaults,
		KEYS.ragEndpoints,
		KEYS.ui,
	])
	const invalid: LocalKey[] = []
	const rawEndpoints = raw[KEYS.endpoints]
	const endpoints = isFsEndpoints(rawEndpoints) ? rawEndpoints : null
	if (!endpoints) invalid.push('endpoints')
	const rawRoles = raw[KEYS.roles]
	const roles = isFsRoles(rawRoles) ? rawRoles : null
	if (!roles) invalid.push('roles')
	const rawDefaults = raw[KEYS.defaults]
	const defaults = isFsDefaults(rawDefaults) ? rawDefaults : null
	if (!defaults) invalid.push('defaults')
	const rawRag = raw[KEYS.ragEndpoints]
	const ragEndpoints = isFsRagEndpoints(rawRag) ? rawRag : null
	if (!ragEndpoints) invalid.push('ragEndpoints')
	const rawUi = raw[KEYS.ui]
	const ui = isFsUi(rawUi) ? { ...rawUi, language: rawUi.language ?? 'auto' } : null
	if (!ui) invalid.push('ui')

	return {
		invalid,
		settings: {
			endpoints: endpoints ?? { selectedId: null, list: [], lastUsedId: null },
			roles: roles ?? { custom: [], overrides: {} },
			defaults: defaults ?? defaultDefaults(),
			ragEndpoints: ragEndpoints ?? { list: [] },
			ui: ui ?? defaultUi(),
		},
	}
}

export async function writeSettingsKey(
	area: StorageAreaLike,
	key: LocalKey,
	value: unknown,
): Promise<SettingsUpdateResult> {
	if (!isValidSettingsValue(key, value)) {
		return { ok: false, detail: 'Invalid settings value for ' + key }
	}
	await area.set({ [KEYS[key]]: value })
	return { ok: true }
}

export function sessionKeyName(key: SessionKey): string {
	return KEYS[key]
}
