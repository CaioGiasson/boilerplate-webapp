import Stripe from 'stripe'
import { AiVendorError } from '@/services/AI/AiVendorError'
import { CircuitBreaker } from '@/utils/circuitBreaker'

/** Process-local breakers for external dependencies (REL-02). */
export const brevoCircuitBreaker = new CircuitBreaker('brevo', {
	failureThreshold: 5,
	resetTimeoutMs: 30_000,
})

export const spacesCircuitBreaker = new CircuitBreaker('spaces', {
	failureThreshold: 5,
	resetTimeoutMs: 30_000,
})

/** Pedido inválido de uma pessoa não pode tirar o fornecedor do ar para as outras. */
const isVendorDown = (error: unknown): boolean =>
	!(error instanceof AiVendorError) || error.canFallback || error.failure === 'interrupted'

/** Quem cansou de esperar um fornecedor travado não prova que ele está bem. */
const isCancelled = (error: unknown): boolean => error instanceof AiVendorError && error.failure === 'cancelled'

export const openAiCircuitBreaker = new CircuitBreaker('openai', {
	failureThreshold: 5,
	resetTimeoutMs: 30_000,
	isFailure: isVendorDown,
	isInconclusive: isCancelled,
})

export const anthropicCircuitBreaker = new CircuitBreaker('anthropic', {
	failureThreshold: 5,
	resetTimeoutMs: 30_000,
	isFailure: isVendorDown,
	isInconclusive: isCancelled,
})

export const turnstileCircuitBreaker = new CircuitBreaker('turnstile', {
	failureThreshold: 5,
	resetTimeoutMs: 30_000,
})

/** Pedido recusado (reembolso acima do valor, sessão que não existe) não prova que a Stripe caiu. */
const isStripeDown = (error: unknown): boolean =>
	!(error instanceof Stripe.errors.StripeInvalidRequestError) &&
	!(error instanceof Stripe.errors.StripeIdempotencyError)

export const stripeCircuitBreaker = new CircuitBreaker('stripe', {
	failureThreshold: 5,
	resetTimeoutMs: 30_000,
	isFailure: isStripeDown,
})

export function resetExternalBreakersForTests(): void {
	brevoCircuitBreaker.resetForTests()
	spacesCircuitBreaker.resetForTests()
	anthropicCircuitBreaker.resetForTests()
	openAiCircuitBreaker.resetForTests()
	turnstileCircuitBreaker.resetForTests()
	stripeCircuitBreaker.resetForTests()
}
