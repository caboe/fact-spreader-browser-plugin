export type UiLocale = 'en' | 'de' | 'es' | 'fr' | 'pt'
export type UiLanguage = 'auto' | UiLocale
export type ApiType = 'openai' | 'anthropic' | 'gemini'
export type RolePlacement = 'system' | 'inline'
export type RagMode = 'local' | 'global' | 'hybrid' | 'naive' | 'mix'
export type ModelMode = 'auto' | 'manual'

export interface ModelList {
	list: string[]
	fetchedAt: number
}

export interface Endpoint {
	id: string
	title: string
	url: string
	modelsUrl?: string
	apiKey: string
	model: string
	models: ModelList | null
	modelMode: ModelMode
	canProcessImages: boolean
	canProcessVideo: boolean
	rolePlacement: RolePlacement
	apiType: ApiType
	maxTokens?: number
}

export interface RagEndpoint {
	id: string
	title: string
	url: string
	apiKey: string
	mode: RagMode
	top_k: number
}

export interface Role {
	id: string
	role: string
}

export interface SamplingParam {
	value: number
	enabled: boolean
}

export interface Sampling {
	temperature: SamplingParam
	top_p: SamplingParam
	frequency_penalty: SamplingParam
	presence_penalty: SamplingParam
}

export type InputKind = 'text' | 'image' | 'video'
export type InputSource = 'selection' | 'contextMenu' | 'imagePick' | 'typed'
export type VideoKind = 'youtube' | 'file'

export type ActiveInput = 'selection' | 'manual'

/** Ordered segment of a page selection, interleaving text and images. */
export type InputPart = { type: 'text'; text: string } | { type: 'image'; mediaId: string }
export type PageSelectionSegment = { type: 'text'; text: string } | { type: 'image'; src: string }

export interface Input {
	kind: InputKind
	text?: string
	mediaId?: string
	/** All images of a page selection; mediaId holds the first one. */
	mediaIds?: string[]
	/** Ordered text/image sequence of a combined page selection. */
	parts?: InputPart[]
	videoUrl?: string
	videoKind?: VideoKind
	mimeType?: string
	sourceUrl?: string
	source: InputSource
	edited: boolean
}

export interface DraftContext {
	enabled: boolean
	text: string
	/** Images attached as reference context (media records in IndexedDB). */
	mediaIds?: string[]
}

export type RunState =
	| 'LOADING'
	| 'FETCHING_RAG'
	| 'THINKING'
	| 'STREAMING'
	| 'FINISHED'
	| 'ERROR'
	| 'CANCELLED'
	| 'INTERRUPTED'

export const RUN_STATES: RunState[] = [
	'LOADING',
	'FETCHING_RAG',
	'THINKING',
	'STREAMING',
	'FINISHED',
	'ERROR',
	'CANCELLED',
	'INTERRUPTED',
]

export const ERROR_CODES = [
	'NO_TAB',
	'STORAGE_ERROR',
	'NO_CONTENT_SCRIPT',
	'RESTRICTED_URL',
	'EMPTY_INPUT',
	'NO_ENDPOINT',
	'ENDPOINT_NOT_CAPABLE',
	'MEDIA_MISSING',
	'RUN_ACTIVE',
	'RUN_NOT_FOUND',
	'RESULT_NOT_FOUND',
	'PENDING_NOT_FOUND',
	'INVALID_KEY',
	'IMAGE_UNAVAILABLE',
	'HOST_PERMISSION_MISSING',
	'IMAGE_TOO_LARGE',
	'VIDEO_TOO_LARGE',
	'NO_VIDEO',
	'ABORTED',
	'WORKER_RESTARTED',
	'AUTH_FAILED',
	'RATE_LIMITED',
	'NETWORK',
	'EMPTY_LIST',
	'ORIGIN_MISMATCH',
	'UNSUPPORTED',
	'BAD_RESPONSE',
	'HTTP_ERROR',
] as const

export type ErrorCode = (typeof ERROR_CODES)[number]

export interface RunError {
	code: ErrorCode
	detail?: string
}

export interface RunResult {
	runId: string
	state: RunState
	text: string
	reasoning?: string
	error?: RunError
	endpointTitle: string
	model: string
	roleName: string
	startedAt: number
	finishedAt?: number
	partial: boolean
	seen: boolean
	warnings: string[]
}

export interface Draft {
	input: Input
	context: DraftContext
	/** Manual text typed in the popup while images are attached. */
	manualText?: string
	/** Which input is sent when both page images and manual text exist. */
	activeInput?: ActiveInput
	/** Enable model thinking/reasoning for the next check (default: off). */
	thinking?: boolean
	result?: RunResult
	updatedAt: number
}

export interface PendingCapture {
	id: string
	kind: InputKind
	role?: 'input' | 'context'
	source?: InputSource
	text?: string
	mediaId?: string
	mimeType?: string
	videoUrl?: string
	videoKind?: VideoKind
	sourceUrl?: string
	createdAt: number
	expiresAt: number
}

export interface CapturePayload {
	kind: InputKind
	role?: 'input' | 'context'
	source: InputSource
	text?: string
	mediaId?: string
	mimeType?: string
	videoUrl?: string
	videoKind?: VideoKind
	sourceUrl?: string
}

export interface ActiveRun {
	runId: string
	tabId: number
	state: RunState
	startedAt: number
	heartbeatAt: number
}

export interface FsMeta {
	schemaVersion: number
	migratedFrom: number | null
	migratedAt: number | null
}

export interface FsEndpoints {
	selectedId: string | null
	list: Endpoint[]
	lastUsedId: string | null
}

export interface FsRoles {
	custom: Role[]
	overrides: Record<string, string>
	templateOverride?: string
}

export interface FsDefaults {
	roleId: string
	wordCount: number
	sampling: Sampling
	useRag: boolean
	ragEndpointIds: string[]
}

export interface FsRagEndpoints {
	list: RagEndpoint[]
}

export interface FsUi {
	hasSeenIntroduction: boolean
	/** 'auto' or missing follows chrome.i18n.getUILanguage(). */
	language?: UiLanguage
}

export type FsDrafts = Record<string, Draft>
export type FsPending = Record<string, PendingCapture[]>
export type FsActiveRun = ActiveRun | null

export interface Settings {
	endpoints: FsEndpoints
	roles: FsRoles
	defaults: FsDefaults
	ragEndpoints: FsRagEndpoints
	ui: FsUi
}

export interface CaptureSelection {
	text: string
	url: string
	title: string
	imageSrcs?: string[]
	segments?: PageSelectionSegment[]
}

export interface CaptureState {
	selection: CaptureSelection | null
	canPrefill: boolean
	canPick: boolean
}

export interface Snapshot {
	tabId: number
	draft: Draft | null
	pending: PendingCapture[]
	activeRun: ActiveRun | null
	settings: Settings
	capture: CaptureState
	/** Transient capture problem (e.g. image failed to load) surfaced in the popup. */
	captureError?: string | null
}

export interface ApiError {
	ok: false
	code: ErrorCode
	detail?: string
}
