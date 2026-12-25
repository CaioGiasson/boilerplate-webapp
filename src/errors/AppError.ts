type AppErrorValue = string | number | boolean | null

/**
 * Vai na resposta, para quem chamou a API: só o que essa pessoa pode ver.
 * Só valores simples, para um registro inteiro do banco não passar por engano.
 */
export type AppErrorData = Readonly<Record<string, AppErrorValue | readonly AppErrorValue[]>>

export type AppErrorParams = {
	message: string
	code: string
	statusCode: number
	cause?: unknown
	data?: AppErrorData
}

export abstract class AppError extends Error {
	readonly code: string
	readonly statusCode: number
	readonly cause?: unknown
	readonly data?: AppErrorData

	constructor(params: AppErrorParams) {
		super(params.message)
		this.name = this.constructor.name
		this.code = params.code
		this.statusCode = params.statusCode
		this.cause = params.cause
		this.data = params.data
	}
}
