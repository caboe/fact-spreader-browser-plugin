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
export interface TestRagEndpointRequest {
	type: 'testRagEndpoint'
	ragDraft: unknown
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
	| TestRagEndpointRequest
	| SaveSettingsRequest
	| UpdateDraftRequest

export type ContentRequest =
	| CaptureGetSelectionRequest
	| CaptureStartImagePickRequest
	| CaptureStopImagePickRequest
	| CaptureStartRegionPickRequest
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
	'testRagEndpoint',
	'saveSettings',
	'updateDraft',
	'capture:getSelection',
	'capture:startImagePick',
	'capture:stopImagePick',
	'capture:startRegionPick',
	'capture:regionPicked',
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

export const CONTENT_TO_BACKGROUND_TYPES: ReadonlySet<string> = new Set([
	'capture:regionPicked',
	'capture:imagePicked',
])

/**
 * Defense-in-depth message routing rule: UI requests are only accepted from our
 * own extension pages in the top frame (sender.url starts with getURL('')). A tab
 * opening options.html/popup.html also has sender.tab set, so sender.url decides.
 * Content-script senders (web-page sender.url + sender.tab) may only report capture
 * results, and handlers take tabId from sender.tab.id rather than the payload.
 */
export function isAllowedBackgroundSender(
	message: ProtocolRequest,
	sender: { id?: string; url?: string; frameId?: number; tab?: { id?: number } },
	extensionId: string,
	extensionBaseUrl: string,
): boolean {
	if (sender.id !== extensionId) return false
	const fromExtensionPage = Boolean(sender.url && sender.url.startsWith(extensionBaseUrl))
	if (fromExtensionPage) {
		if (sender.frameId !== undefined && sender.frameId !== 0) return false
		return isUiRequest(message)
	}
	if (!sender.tab || sender.tab.id === undefined) return false
	return CONTENT_TO_BACKGROUND_TYPES.has(message.type)
}
