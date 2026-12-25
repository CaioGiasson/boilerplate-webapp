import type {
	ModeratedContentType,
	ModerationDecisionName,
	ModerationQueue,
	ModerationStatus,
	ReportReason,
} from '@/constants/moderation'
import { fetchApi, parseApiResponse } from '@/lib/api-error'

export type ModerationCaseRow = {
	id: string
	contentType: ModeratedContentType
	status: ModerationStatus
	ownerNickname: string | null
	reportCount: number
	createdAt: string
}

export type ModerationCasesPage = {
	items: ModerationCaseRow[]
	pageInfo: { nextCursor: string | null; hasNext: boolean; limit: number }
}

export type ModerationCaseDetail = ModerationCaseRow & {
	contentId: string
	label: string | null
	updatedAt: string
	appealText: string | null
	appealedAt: string | null
	reports: Array<{
		id: string
		reason: ReportReason
		details: string | null
		reporterNickname: string | null
		createdAt: string
	}>
	decisions: Array<{
		decision: ModerationDecisionName
		reason: string
		adminNickname: string | null
		createdAt: string
	}>
}

export type ModerationAppealView = {
	contentType: ModeratedContentType
	status: ModerationStatus
	reason: string | null
	decidedAt: string | null
	appealText: string | null
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
	const response = await fetchApi(url, {
		method: 'POST',
		credentials: 'include',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify(body),
	})
	return parseApiResponse<T>(response)
}

export async function reportContentRequest(input: {
	contentType: ModeratedContentType
	contentId: string
	reason: ReportReason
	details?: string
}): Promise<void> {
	await postJson('/api/v1/moderation/reports', input)
}

export async function listModerationCasesRequest(params: {
	queue: ModerationQueue
	cursor?: string
}): Promise<ModerationCasesPage> {
	const search = new URLSearchParams({ queue: params.queue })
	if (params.cursor) search.set('cursor', params.cursor)
	const response = await fetchApi(`/api/v1/admin/moderation/cases?${search}`, { credentials: 'include' })
	return parseApiResponse<ModerationCasesPage>(response)
}

export async function getModerationCaseRequest(id: string): Promise<ModerationCaseDetail> {
	const response = await fetchApi(`/api/v1/admin/moderation/cases/${encodeURIComponent(id)}`, {
		credentials: 'include',
	})
	return parseApiResponse<ModerationCaseDetail>(response)
}

export async function decideModerationRequest(input: {
	contentType: ModeratedContentType
	contentId: string
	decision: ModerationDecisionName
	reason: string
	seenAt?: string
}): Promise<{ status: ModerationStatus }> {
	return postJson('/api/v1/admin/moderation/decisions', input)
}

export async function getModerationAppealRequest(token: string): Promise<ModerationAppealView> {
	const response = await fetchApi(`/api/v1/moderation/appeal?token=${encodeURIComponent(token)}`)
	return parseApiResponse<ModerationAppealView>(response)
}

export async function appealModerationRequest(input: { token: string; text: string }): Promise<void> {
	await postJson('/api/v1/moderation/appeal', input)
}
