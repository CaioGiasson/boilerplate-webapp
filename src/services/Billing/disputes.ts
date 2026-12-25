/**
 * Situações em que a Stripe já tirou o dinheiro da conta. `warning_*` é só um pedido de informação, `won` devolve o
 * dinheiro e `prevented` vira reembolso, que já é contado à parte.
 */
const WITHHELD = new Set(['needs_response', 'under_review', 'appeal_needs_response', 'appeal_under_review', 'lost'])

/** Espera prova da administração. */
const NEEDS_RESPONSE = new Set(['needs_response', 'warning_needs_response', 'appeal_needs_response'])

const CLOSED = new Set(['won', 'lost', 'warning_closed', 'prevented'])

export const withholdsDelivery = (status: string | null): boolean => status !== null && WITHHELD.has(status)

export const disputeNeedsResponse = (status: string | null): boolean => status !== null && NEEDS_RESPONSE.has(status)

export const isDisputeClosed = (status: string | null): boolean => status !== null && CLOSED.has(status)
