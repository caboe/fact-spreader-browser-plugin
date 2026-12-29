import type { ErrorCode, InputKind } from '../model/types'
import type { LocalKey } from '../model/schema'

export interface GetSnapshotRequest {
	type: 'getSnapshot'
	tabId: number
}
export interface StartRunRequest {
	type: 'startRun'
	tabId: number
}
export interface CancelRunRequest {
	type: 'cancelRun'
	runId: string
}
export interface ResolvePendingRequest {
	type: 'resolvePending'
	tabId: number
	pendingId: string
	decision: 'accept' | 'discard' | 'append'
}
export interface ResetDraftRequest {
	type: 'resetDraft'
	tabId: number
}
export interface ApplyPageSelectionRequest {
	type: 'applyPageSelection'
	tabId: number
}
export interface StartImagePickRequest {
	type: 'startImagePick'
	tabId: number
	/** Where the picked image goes: main input (default) or context. */
	role?: 'input' | 'context'
}
export interface StopImagePickRequest {
	type: 'stopImagePick'
	tabId: number
}
export interface StartRegionPickRequest {
	type: 'startRegionPick'
	tabId: number
	/** Where the picked region goes: main input (default) or context. */
	role?: 'input' | 'context'
}
export interface SetResultSeenRequest {
	type: 'setResultSeen'
	tabId: number
	runId: string
}
export interface ListModelsRequest {
	type: 'listModels'
	endpointDraft: unknown
	force?: boolean
}
export interface TestEndpointRequest {
	type: 'testEndpoint'
	endpointDraft: unknown
}
export interface SaveSettingsRequest {
	type: 'saveSettings'
	key: LocalKey
	value: unknown
}
export interface UpdateDraftRequest {
	type: 'updateDraft'
	tabId: number
	patch: {
		input?: Partial<import('../model/types').Input>
		context?: Partial<import('../model/types').DraftContext>
		thinking?: boolean
		manualText?: string
		activeInput?: import('../model/types').ActiveInput
	}
}

export interface CaptureGetSelectionRequest {
	type: 'capture:getSelection'
}
export interface CaptureStartImagePickRequest {
	type: 'capture:startImagePick'
}
export interface CaptureStopImagePickRequest {
	type: 'capture:stopImagePick'
}
export interface CaptureStartRegionPickRequest {
	type: 'capture:startRegionPick'
}
export interface CaptureResolveVideoRequest {
	type: 'capture:resolveVideo'
}
export interface CaptureImagePickedRequest {
	type: 'capture:imagePicked'
	srcUrl: string
	sourceUrl?: string
	dataUrl?: string
	role?: 'input' | 'context'
}
export interface CaptureRegionPickedRequest {
	type: 'capture:regionPicked'
	segments: import('../model/types').PageSelectionSegment[]
	text?: string
	sourceUrl?: string
	role?: 'input' | 'context'
}

export type UiRequest =
	| GetSnapshotRequest
	| StartRunRequest
	| CancelRunRequest
	| ResolvePendingRequest
	| ResetDraftRequest
	| ApplyPageSelectionRequest
	| StartImagePickRequest
	| StopImagePickRequest
	| StartRegionPickRequest
	| SetResultSeenRequest
	| ListModelsRequest
	| TestEndpointRequest
	| SaveSettingsRequest
	| UpdateDraftRequest

export type ContentRequest =
	| CaptureGetSelectionRequest
	| CaptureStartImagePickRequest
	| CaptureStopImagePickRequest
	| CaptureStartRegionPickRequest
	| CaptureResolveVideoRequest
	| CaptureImagePickedRequest
	| CaptureRegionPickedRequest

export type ProtocolRequest = UiRequest | ContentRequest

export interface Failure {
	ok: false
	code: ErrorCode
	detail?: string
}

export type Response = { ok: true } & Record<string, unknown>

const TYPES = new Set<string>([
	'getSnapshot',
	'startRun',
	'cancelRun',
	'resolvePending',
	'resetDraft',
	'applyPageSelection',
	'startImagePick',
	'stopImagePick',
	'startRegionPick',
	'setResultSeen',
	'listModels',
	'testEndpoint',
	'saveSettings',
	'updateDraft',
	'capture:getSelection',
	'capture:startImagePick',
	'capture:stopImagePick',
	'capture:startRegionPick',
	'capture:regionPicked',
	'capture:resolveVideo',
	'capture:imagePicked',
])

export function isProtocolRequest(value: unknown): value is ProtocolRequest {
	return (
		typeof value === 'object' &&
		value !== null &&
		typeof (value as { type?: unknown }).type === 'string' &&
		TYPES.has((value as { type: string }).type)
	)
}

export function isUiRequest(value: ProtocolRequest): value is UiRequest {
	return !value.type.startsWith('capture:')
}

export interface SelectionCapture {
	text: string
	pageUrl: string
	title: string
}

export interface VideoCapture {
	kind: InputKind | 'video'
	url?: string
	pageUrl: string
	title: string
}
