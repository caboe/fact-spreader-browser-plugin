import type {
	ApiType,
	Draft,
	DraftContext,
	Endpoint,
	ErrorCode,
	FsActiveRun,
	FsDefaults,
	FsDrafts,
	FsEndpoints,
	FsMeta,
	FsPending,
	FsRagEndpoints,
	FsRoles,
	FsUi,
	Input,
	ModelList,
	PendingCapture,
	RagEndpoint,
	RagMode,
	Role,
	RunError,
	RunResult,
	RunState,
	Sampling,
	SamplingParam,
	UiLanguage,
} from './types'
import { ERROR_CODES, RUN_STATES } from './types'
import { basicRoles } from '../prompt/roleTemplate'

export const SCHEMA_VERSION = 6

export const KEYS = {
	meta: 'fs:meta',
	endpoints: 'fs:endpoints',
	roles: 'fs:roles',
	defaults: 'fs:defaults',
	ragEndpoints: 'fs:ragEndpoints',
	ui: 'fs:ui',
	drafts: 'fs:drafts',
	activeRun: 'fs:activeRun',
	pending: 'fs:pending',
} as const

export type LocalKey = 'endpoints' | 'roles' | 'defaults' | 'ragEndpoints' | 'ui'
export type SessionKey = 'drafts' | 'activeRun' | 'pending'

export const OLD_KEYS = [
	'unifiedState',
	'endpoints',
	'apiRequest',
	'modelParams',
	'customRoles',
	'ragEndpoints',
	'hasSeenIntroduction',
	'popupState',
	'factCheckExtensionTheme',
	'pendingContextMenuImage',
	'pendingContextMenuText',
	'pendingContextMenuContext',
] as const

export const DEFAULT_ROLE_ID = basicRoles[0].id
export const DEFAULT_WORD_COUNT = 50

export const MODEL_PARAM_DEFAULTS = {
	temperature: 0.9,
	top_p: 0.93,
	frequency_penalty: 0.5,
	presence_penalty: 0.4,
} as const

export function defaultSampling(): Sampling {
	return {
		temperature: { value: MODEL_PARAM_DEFAULTS.temperature, enabled: true },
		top_p: { value: MODEL_PARAM_DEFAULTS.top_p, enabled: true },
		frequency_penalty: { value: MODEL_PARAM_DEFAULTS.frequency_penalty, enabled: true },
		presence_penalty: { value: MODEL_PARAM_DEFAULTS.presence_penalty, enabled: true },
	}
}

export function defaultEndpoints(): FsEndpoints {
	return { selectedId: null, list: [], lastUsedId: null }
}

export function defaultRoles(): FsRoles {
	return { custom: [], overrides: {} }
}

export function defaultDefaults(): FsDefaults {
	return {
		roleId: DEFAULT_ROLE_ID,
		wordCount: DEFAULT_WORD_COUNT,
		sampling: defaultSampling(),
		useRag: true,
		ragEndpointIds: [],
	}
}

export function defaultRagEndpoints(): FsRagEndpoints {
	return { list: [] }
}

export function defaultUi(): FsUi {
	return { hasSeenIntroduction: false, language: 'auto' }
}

export function defaultMeta(now: number): FsMeta {
	return { schemaVersion: SCHEMA_VERSION, migratedFrom: null, migratedAt: now }
}

export function newId(): string {
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
		return crypto.randomUUID()
	}
	return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10)
}

export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function clampWordCount(value: unknown): number {
	const n =
		typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : DEFAULT_WORD_COUNT
	return Math.min(500, Math.max(3, n))
}

const API_TYPES: ApiType[] = ['openai', 'anthropic', 'gemini']
const RAG_MODES: RagMode[] = ['local', 'global', 'hybrid', 'naive', 'mix']
const RUN_STATE_SET = new Set<string>(RUN_STATES)
const ERROR_CODE_SET = new Set<string>(ERROR_CODES)

const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback)
const bool = (v: unknown, fallback = false): boolean => (typeof v === 'boolean' ? v : fallback)
const num = (v: unknown, fallback: number): number =>
	typeof v === 'number' && Number.isFinite(v) ? v : fallback

export function isModelList(v: unknown): v is ModelList {
	return (
		isRecord(v) &&
		Array.isArray(v.list) &&
		v.list.every((x) => typeof x === 'string') &&
		typeof v.fetchedAt === 'number'
	)
}

export function isEndpoint(v: unknown): v is Endpoint {
	return (
		isRecord(v) &&
		typeof v.id === 'string' &&
		typeof v.title === 'string' &&
		typeof v.url === 'string' &&
		typeof v.apiKey === 'string' &&
		typeof v.model === 'string' &&
		(v.models === null || isModelList(v.models)) &&
		(v.modelMode === 'auto' || v.modelMode === 'manual') &&
		typeof v.canProcessImages === 'boolean' &&
		typeof v.canProcessVideo === 'boolean' &&
		(v.rolePlacement === 'system' || v.rolePlacement === 'inline') &&
		API_TYPES.includes(v.apiType as ApiType) &&
		(v.maxTokens === undefined || typeof v.maxTokens === 'number') &&
		(v.modelsUrl === undefined || typeof v.modelsUrl === 'string')
	)
}

export function isEndpointList(v: unknown): v is Endpoint[] {
	return Array.isArray(v) && v.every(isEndpoint)
}

export function isFsEndpoints(v: unknown): v is FsEndpoints {
	return (
		isRecord(v) &&
		(v.selectedId === null || typeof v.selectedId === 'string') &&
		isEndpointList(v.list) &&
		(v.lastUsedId === null || typeof v.lastUsedId === 'string')
	)
}

export function isRagEndpoint(v: unknown): v is RagEndpoint {
	return (
		isRecord(v) &&
		typeof v.id === 'string' &&
		typeof v.title === 'string' &&
		typeof v.url === 'string' &&
		typeof v.apiKey === 'string' &&
		RAG_MODES.includes(v.mode as RagMode) &&
		typeof v.top_k === 'number' &&
		Number.isFinite(v.top_k)
	)
}

export function isFsRagEndpoints(v: unknown): v is FsRagEndpoints {
	return isRecord(v) && Array.isArray(v.list) && v.list.every(isRagEndpoint)
}

export function isRole(v: unknown): v is Role {
	return isRecord(v) && typeof v.id === 'string' && typeof v.role === 'string'
}

export function isFsRoles(v: unknown): v is FsRoles {
	if (!isRecord(v) || !Array.isArray(v.custom) || !v.custom.every(isRole)) return false
	if (!isRecord(v.overrides)) return false
	if (!Object.values(v.overrides).every((x) => typeof x === 'string')) return false
	if (v.templateOverride !== undefined && typeof v.templateOverride !== 'string') return false
	const seen = new Set<string>(basicRoles.map((role) => role.id))
	for (const role of v.custom) {
		const id = role.id.trim()
		if (!id || seen.has(id)) return false
		seen.add(id)
	}
	return true
}

export function isSamplingParam(v: unknown): v is SamplingParam {
	return (
		isRecord(v) &&
		typeof v.value === 'number' &&
		Number.isFinite(v.value) &&
		typeof v.enabled === 'boolean'
	)
}

export function isSampling(v: unknown): v is Sampling {
	return (
		isRecord(v) &&
		isSamplingParam(v.temperature) &&
		isSamplingParam(v.top_p) &&
		isSamplingParam(v.frequency_penalty) &&
		isSamplingParam(v.presence_penalty)
	)
}

export function isFsDefaults(v: unknown): v is FsDefaults {
	return (
		isRecord(v) &&
		typeof v.roleId === 'string' &&
		typeof v.wordCount === 'number' &&
		isSampling(v.sampling) &&
		typeof v.useRag === 'boolean' &&
		Array.isArray(v.ragEndpointIds) &&
		v.ragEndpointIds.every((x) => typeof x === 'string')
	)
}

export function isUiLanguage(v: unknown): v is UiLanguage {
	return v === 'auto' || v === 'en' || v === 'de' || v === 'es' || v === 'fr' || v === 'pt'
}

export function isFsUi(v: unknown): v is FsUi {
	return (
		isRecord(v) &&
		typeof v.hasSeenIntroduction === 'boolean' &&
		(v.language === undefined || isUiLanguage(v.language))
	)
}

export function isFsMeta(v: unknown): v is FsMeta {
	return (
		isRecord(v) &&
		typeof v.schemaVersion === 'number' &&
		(v.migratedFrom === null || typeof v.migratedFrom === 'number') &&
		(v.migratedAt === null || typeof v.migratedAt === 'number')
	)
}

export function isInput(v: unknown): v is Input {
	if (!isRecord(v)) return false
	if (!['text', 'image', 'video'].includes(v.kind as string)) return false
	if (!['selection', 'contextMenu', 'imagePick', 'typed'].includes(v.source as string)) return false
	if (typeof v.edited !== 'boolean') return false
	const optionalStrings = ['text', 'mediaId', 'videoUrl', 'mimeType', 'sourceUrl']
	for (const k of optionalStrings) {
		if (v[k] !== undefined && typeof v[k] !== 'string') return false
	}
	if (
		v.mediaIds !== undefined &&
		(!Array.isArray(v.mediaIds) || !v.mediaIds.every((x) => typeof x === 'string'))
	) {
		return false
	}
	if (v.parts !== undefined) {
		if (!Array.isArray(v.parts)) return false
		for (const p of v.parts) {
			if (!isRecord(p)) return false
			if (p.type === 'text' && typeof p.text === 'string') continue
			if (p.type === 'image' && typeof p.mediaId === 'string') continue
			return false
		}
	}
	return v.videoKind === undefined || v.videoKind === 'youtube' || v.videoKind === 'file'
}

export function isDraftContext(v: unknown): v is DraftContext {
	return (
		isRecord(v) &&
		typeof v.enabled === 'boolean' &&
		typeof v.text === 'string' &&
		(v.mediaIds === undefined ||
			(Array.isArray(v.mediaIds) && v.mediaIds.every((x) => typeof x === 'string')))
	)
}

export function isRunError(v: unknown): v is RunError {
	return (
		isRecord(v) &&
		typeof v.code === 'string' &&
		ERROR_CODE_SET.has(v.code) &&
		(v.detail === undefined || typeof v.detail === 'string')
	)
}

export function isRunResult(v: unknown): v is RunResult {
	return (
		isRecord(v) &&
		typeof v.runId === 'string' &&
		typeof v.state === 'string' &&
		RUN_STATE_SET.has(v.state as string) &&
		typeof v.text === 'string' &&
		typeof v.endpointTitle === 'string' &&
		typeof v.model === 'string' &&
		typeof v.roleName === 'string' &&
		typeof v.startedAt === 'number' &&
		typeof v.partial === 'boolean' &&
		typeof v.seen === 'boolean' &&
		Array.isArray(v.warnings) &&
		v.warnings.every((x) => typeof x === 'string') &&
		(v.error === undefined || isRunError(v.error))
	)
}

export function isDraft(v: unknown): v is Draft {
	return (
		isRecord(v) &&
		isInput(v.input) &&
		isDraftContext(v.context) &&
		(v.manualText === undefined || typeof v.manualText === 'string') &&
		(v.activeInput === undefined || v.activeInput === 'selection' || v.activeInput === 'manual') &&
		(v.thinking === undefined || typeof v.thinking === 'boolean') &&
		(v.result === undefined || isRunResult(v.result)) &&
		typeof v.updatedAt === 'number'
	)
}

export function isFsDrafts(v: unknown): v is FsDrafts {
	return isRecord(v) && Object.values(v).every(isDraft)
}

export function isPendingCapture(v: unknown): v is PendingCapture {
	return (
		isRecord(v) &&
		typeof v.id === 'string' &&
		typeof v.kind === 'string' &&
		['text', 'image', 'video'].includes(v.kind as string) &&
		typeof v.createdAt === 'number' &&
		typeof v.expiresAt === 'number'
	)
}

export function isFsPending(v: unknown): v is FsPending {
	return (
		isRecord(v) &&
		Object.values(v).every((list) => Array.isArray(list) && list.every(isPendingCapture))
	)
}

export function isActiveRun(v: unknown): v is Exclude<FsActiveRun, null> {
	return (
		isRecord(v) &&
		typeof v.runId === 'string' &&
		typeof v.tabId === 'number' &&
		typeof v.state === 'string' &&
		RUN_STATE_SET.has(v.state) &&
		typeof v.startedAt === 'number' &&
		typeof v.heartbeatAt === 'number'
	)
}

export function isFsActiveRun(v: unknown): v is FsActiveRun {
	return v === null || isActiveRun(v)
}

/** Validates a value for one of the five settings keys that saveSettings may write. */
export function isValidSettingsValue(key: LocalKey, value: unknown): boolean {
	switch (key) {
		case 'endpoints':
			return isFsEndpoints(value)
		case 'roles':
			return isFsRoles(value)
		case 'defaults':
			return isFsDefaults(value)
		case 'ragEndpoints':
			return isFsRagEndpoints(value)
		case 'ui':
			return isFsUi(value)
	}
}

export function isErrorCode(v: unknown): v is ErrorCode {
	return typeof v === 'string' && ERROR_CODE_SET.has(v)
}

export function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error)
}

export { str as asString, bool as asBool, num as asNumber }
