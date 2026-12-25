/**
 * Tipos de conteúdo que podem ser denunciados e removidos. Novo tipo: acrescente aqui, em
 * `src/useCases/shared/moderatedContent.ts` e nos textos (`docs/operators/moderation.md`).
 */
export const MODERATED_CONTENT_TYPES = ['account'] as const
export type ModeratedContentType = (typeof MODERATED_CONTENT_TYPES)[number]

export const REPORT_REASONS = ['spam', 'harassment', 'sexual', 'violence', 'illegal', 'other'] as const
export type ReportReason = (typeof REPORT_REASONS)[number]

/** `appealed` e `upheld` também estão removidos: aguardando a resposta do recurso, e com o recurso negado. */
export const MODERATION_STATUSES = ['open', 'dismissed', 'removed', 'appealed', 'upheld'] as const
export type ModerationStatus = (typeof MODERATION_STATUSES)[number]

export const MODERATION_DECISIONS = ['remove', 'dismiss', 'restore', 'uphold'] as const
export type ModerationDecisionName = (typeof MODERATION_DECISIONS)[number]

/** Situações em que cada decisão cabe, e a situação que ela deixa. `null` é conteúdo ainda sem caso. */
export const DECISION_RULES: Record<
	ModerationDecisionName,
	{ from: readonly (ModerationStatus | null)[]; to: ModerationStatus }
> = {
	remove: { from: [null, 'open', 'dismissed'], to: 'removed' },
	dismiss: { from: ['open'], to: 'dismissed' },
	restore: { from: ['removed', 'appealed', 'upheld'], to: 'dismissed' },
	uphold: { from: ['appealed'], to: 'upheld' },
}

/** Filtros da fila do admin. `pending` é o que espera uma decisão. */
export const MODERATION_QUEUES = {
	pending: ['open', 'appealed'],
	removed: ['removed', 'appealed', 'upheld'],
	all: MODERATION_STATUSES,
} as const satisfies Record<string, readonly ModerationStatus[]>
export type ModerationQueue = keyof typeof MODERATION_QUEUES

export const REPORT_DETAILS_MAX_LENGTH = 1000
export const DECISION_REASON_MAX_LENGTH = 1000
export const APPEAL_TEXT_MAX_LENGTH = 2000
