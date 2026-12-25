import Stripe from 'stripe'
import { getStripeConfig, type StripeConfig } from '@/config/env'
import { IntegrationError, ServiceUnavailableError } from '@/errors'
import { PaymentNotFoundError } from '@/services/Billing/billing.port'
import { stripeCircuitBreaker } from '@/services/resilience/externalBreakers'

const TIMEOUT_MS = 10_000
/** O SDK repete com a mesma chave de idempotência. */
const MAX_RETRIES = 2

/** Conexão com a Stripe: chave, tempo limite, disjuntor e tradução de erros. */
export class StripeClient {
	private client?: Stripe

	constructor(private readonly config: StripeConfig | null = getStripeConfig()) {}

	isEnabled(): boolean {
		return this.config !== null
	}

	connect(): { stripe: Stripe; config: StripeConfig } {
		const { config } = this
		if (!config) throw new ServiceUnavailableError('Payments are not configured')
		const fake = config.fakeUrl ? new URL(config.fakeUrl) : null
		this.client ??= new Stripe(config.secretKey, {
			timeout: TIMEOUT_MS,
			maxNetworkRetries: MAX_RETRIES,
			telemetry: false,
			...(fake && { host: fake.hostname, port: fake.port, protocol: 'http' }),
		})
		return { stripe: this.client, config }
	}

	async call<T>(request: (stripe: Stripe) => Promise<T>): Promise<T> {
		const { stripe } = this.connect()
		try {
			return await stripeCircuitBreaker.execute(() => request(stripe))
		} catch (error: unknown) {
			if (!(error instanceof Stripe.errors.StripeError)) throw error
			throw new IntegrationError(
				`Stripe failed: ${error.type} ${error.code ?? ''} ${error.requestId ?? ''}`,
				error
			)
		}
	}
}

/** O pedido que a Stripe recusou, ou `null` quando a falha é outra. */
export const refusalOf = (error: unknown): Stripe.errors.StripeInvalidRequestError | null =>
	error instanceof IntegrationError && error.cause instanceof Stripe.errors.StripeInvalidRequestError
		? error.cause
		: null

export function throwNotFoundOr(error: unknown): never {
	throw refusalOf(error)?.code === 'resource_missing' ? new PaymentNotFoundError() : error
}

export const idOf = (value: string | { id: string } | null | undefined): string | null =>
	typeof value === 'string' ? value : (value?.id ?? null)
