import { getAiConfig, type AiConfig, type AiVendorConfig, type AiVendorName } from '@/config/env'
import { AI_MAX_INPUT_CHARS, AI_OPERATIONS, type AiOperation } from '@/constants/ai'
import { ServiceUnavailableError, ValidationError } from '@/errors'
import { FEATURE_FLAGS, isFeatureActive } from '@/managers/FeatureFlag.manager'
import LogManager from '@/managers/Log.manager'
import AiLogRecorder from '@/services/AI/AiLog.recorder'
import AiQuota from '@/services/AI/AiQuota'
import { AiVendorError } from '@/services/AI/AiVendorError'
import type { AiGatePort, AiLogRecorderPort, AiPort, AiQuotaPort, AiVendorPort } from '@/services/AI/ai.port'
import type {
	AiCallContext,
	AiLogEntry,
	AiPrompt,
	AiStream,
	ClassifyInput,
	SummarizeOptions,
} from '@/services/AI/ai.types'
import { generateWithFallback } from '@/services/AI/generateWithFallback'
import {
	buildClassifyPrompt,
	buildSummarizePrompt,
	buildTitlePrompt,
	SUMMARIZE_DEFAULT_MAX_CHARS,
	TITLE_MAX_MESSAGES,
	TITLE_MAX_WORDS,
} from '@/services/AI/prompts'
import AnthropicService from '@/services/AI/vendors/Anthropic.service'
import OpenAIService from '@/services/AI/vendors/OpenAI.service'
import { parseProbabilityScore } from '@/utils/parseProbabilityScore'

const QUOTE_AND_MARKDOWN_EDGES = /^["'`*_#\s]+|["'`*_#\s]+$/g

export function sanitizeTitle(raw: string): string {
	const firstLine = raw.split('\n').find((line) => line.trim().length > 0) ?? ''
	const cleaned = firstLine.replace(QUOTE_AND_MARKDOWN_EDGES, '')
	return cleaned.split(/\s+/).filter(Boolean).slice(0, TITLE_MAX_WORDS).join(' ')
}

const pickOutcome = ({ vendor, model, tokenCost = 0 }: { vendor: string; model: string; tokenCost?: number }) => ({
	vendor,
	model,
	tokenCost,
})

type AiServiceDependencies = {
	/** Em ordem de preferência; vazio quando `AI_PROVIDER=none`. */
	vendors: readonly AiVendorPort[]
	recorder: AiLogRecorderPort
	gate: AiGatePort
	quota: AiQuotaPort
}

/**
 * Fachada de IA. Fluxo de toda chamada: flag `ai_enabled` -> cota da pessoa -> fornecedor (ou o seguinte, se ele cair) -> `AiLog`.
 * Use cases que chamam este serviço devem ser `transactional = false` (chamada externa fora de TX).
 */
export default class AIService implements AiPort {
	private readonly vendors: readonly AiVendorPort[]
	private readonly recorder: AiLogRecorderPort
	private readonly gate: AiGatePort
	private readonly quota: AiQuotaPort

	constructor(dependencies: AiServiceDependencies) {
		this.vendors = dependencies.vendors
		this.recorder = dependencies.recorder
		this.gate = dependencies.gate
		this.quota = dependencies.quota
	}

	async generateText(prompt: AiPrompt, context: AiCallContext = {}, stream?: AiStream): Promise<string> {
		this.assertInputSize(prompt.input)
		return this.run(AI_OPERATIONS.GENERATE_TEXT, prompt, context, stream)
	}

	async summarize(text: string, options: SummarizeOptions = {}): Promise<string> {
		this.assertInputSize(text)
		const maxChars = options.maxChars ?? SUMMARIZE_DEFAULT_MAX_CHARS
		const summary = await this.run(
			AI_OPERATIONS.SUMMARIZE,
			buildSummarizePrompt(text, maxChars),
			{ userId: options.userId, contextId: options.contextId },
			options.stream
		)

		return summary.length > maxChars ? `${summary.slice(0, maxChars - 1)}…` : summary
	}

	async generateTitle(messages: string[], context: AiCallContext = {}): Promise<string> {
		const recent = messages.slice(0, TITLE_MAX_MESSAGES)
		this.assertInputSize(recent.join('\n'))
		const raw = await this.run(AI_OPERATIONS.GENERATE_TITLE, buildTitlePrompt(recent), context)

		return sanitizeTitle(raw)
	}

	async classify(input: ClassifyInput, context: AiCallContext = {}): Promise<number> {
		this.assertInputSize(input.text)
		const raw = await this.run(AI_OPERATIONS.CLASSIFY, buildClassifyPrompt(input.text, input.criteria), context)

		return parseProbabilityScore(raw)
	}

	private assertInputSize(text: string): void {
		if (!text.trim()) {
			throw new ValidationError('AI input is required')
		}
		if (text.length > AI_MAX_INPUT_CHARS) {
			throw new ValidationError(`AI input exceeds ${AI_MAX_INPUT_CHARS} characters`)
		}
	}

	private async run(
		operation: AiOperation,
		prompt: AiPrompt,
		context: AiCallContext,
		stream?: AiStream
	): Promise<string> {
		if (!(await this.gate.isEnabled())) {
			throw new ServiceUnavailableError('AI is disabled')
		}
		if (this.vendors.length === 0) {
			throw new ServiceUnavailableError('AI provider is not configured')
		}

		if (context.userId) await this.quota.assertAvailable(context.userId)

		const record = (outcome: Pick<AiLogEntry, 'vendor' | 'model' | 'response' | 'tokenCost' | 'latencyMs'>) =>
			this.recordSafely({
				userId: context.userId,
				contextId: context.contextId,
				query: operation,
				prompt: [prompt.instructions, prompt.input].filter(Boolean).join('\n\n'),
				...outcome,
			})

		const startedAt = Date.now()
		let delivered = ''
		const trackedStream = stream && {
			signal: stream.signal,
			onText: (delta: string) => {
				delivered += delta
				stream.onText(delta)
			},
		}
		try {
			const result = await generateWithFallback(this.vendors, { operation, ...prompt }, trackedStream)
			await record({ ...pickOutcome(result), response: result.text, latencyMs: result.latencyMs })
			return result.text
		} catch (error: unknown) {
			if (!stream || !(error instanceof AiVendorError)) throw error
			// Resposta interrompida também foi cobrada e lida: entra na cota e na auditoria.
			if (error.tokenCost) {
				await record({ ...pickOutcome(error), response: delivered, latencyMs: Date.now() - startedAt })
			}
			if (error.failure === 'cancelled') return delivered
			throw error
		}
	}

	/** Falha de auditoria não derruba uma resposta já obtida (e paga); fica no log de aplicação. */
	private async recordSafely(entry: AiLogEntry): Promise<void> {
		try {
			await this.recorder.record(entry)
		} catch (error: unknown) {
			LogManager.error('Failed to record AI log', {
				query: entry.query,
				errorName: error instanceof Error ? error.name : undefined,
			})
		}
	}
}

let sharedAiService: AIService | undefined

const VENDOR_FACTORIES: Record<AiVendorName, (config: AiVendorConfig) => AiVendorPort> = {
	anthropic: (config) => new AnthropicService(config),
	openai: (config) => new OpenAIService(config),
}

export function createVendors(config: AiConfig): AiVendorPort[] {
	return config.vendors.map((vendor) => VENDOR_FACTORIES[vendor.name](vendor))
}

/** Instância única por processo; com `AI_PROVIDER=none` o serviço responde 503. */
export function getAIService(): AIService {
	if (!sharedAiService) {
		const config = getAiConfig()
		sharedAiService = new AIService({
			vendors: createVendors(config),
			recorder: new AiLogRecorder(),
			gate: { isEnabled: () => isFeatureActive(FEATURE_FLAGS.AI_ENABLED) },
			quota: new AiQuota(config.dailyTokensPerUser),
		})
	}
	return sharedAiService
}

/** Test hook — injeta ou limpa a instância compartilhada. */
export function setAIServiceForTests(service: AIService | undefined): void {
	sharedAiService = service
}
