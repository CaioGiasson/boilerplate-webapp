/** Funções do AI Service. O valor vai para `AiLog.query` e dá nome às variáveis de modelo (`<FORNECEDOR>_MODEL_<CHAVE>`). */
export const AI_OPERATIONS = {
	GENERATE_TEXT: 'generateText',
	SUMMARIZE: 'summarize',
	GENERATE_TITLE: 'generateTitle',
	CLASSIFY: 'classify',
} as const

export type AiOperation = (typeof AI_OPERATIONS)[keyof typeof AI_OPERATIONS]

/** Teto de entrada por chamada: limita custo e superfície de abuso. */
export const AI_MAX_INPUT_CHARS = 20_000
