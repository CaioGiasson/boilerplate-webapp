import LogManager from '@/managers/Log.manager'
import { AiVendorError } from '@/services/AI/AiVendorError'
import type { AiVendorPort } from '@/services/AI/ai.port'
import type { AiStream, AiTextRequest, AiTextResult } from '@/services/AI/ai.types'

export type TimedAiTextResult = AiTextResult & { latencyMs: number }

/**
 * Pede o texto ao primeiro fornecedor e passa ao seguinte quando ele está fora do ar.
 * Os logs levam fornecedor, modelo, tokens e tempo; nunca o prompt nem a resposta.
 */
export async function generateWithFallback(
	vendors: readonly AiVendorPort[],
	request: AiTextRequest,
	stream?: AiStream
): Promise<TimedAiTextResult> {
	for (const [index, vendor] of vendors.entries()) {
		const startedAt = Date.now()
		try {
			const result = await (stream ? vendor.streamText(request, stream) : vendor.generateText(request))
			const latencyMs = Date.now() - startedAt
			LogManager.info('AI call completed', {
				operation: request.operation,
				vendor: result.vendor,
				model: result.model,
				tokenCost: result.tokenCost,
				latencyMs,
				truncated: result.truncated,
			})
			return { ...result, latencyMs }
		} catch (error: unknown) {
			const next = vendors[index + 1]
			const failure = error instanceof AiVendorError ? error : undefined
			if (failure?.failure === 'cancelled') {
				LogManager.info('AI call cancelled', {
					operation: request.operation,
					vendor: vendor.name,
					model: failure.model,
					tokenCost: failure.tokenCost,
					latencyMs: Date.now() - startedAt,
				})
				throw error
			}
			LogManager.warn('AI call failed', {
				operation: request.operation,
				vendor: vendor.name,
				model: failure?.model,
				failure: failure?.failure ?? 'unexpected',
				status: failure?.status,
				tokenCost: failure?.tokenCost,
				latencyMs: Date.now() - startedAt,
				fallbackTo: failure?.canFallback ? next?.name : undefined,
			})
			if (!failure?.canFallback || !next) throw error
		}
	}

	throw new Error('No AI vendor to call')
}
