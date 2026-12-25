import { AppError, type AppErrorData } from './AppError'

export class ClientError extends AppError {
	constructor(message: string, code = 'CLIENT_ERROR', statusCode = 400, data?: AppErrorData) {
		super({ message, code, statusCode, data })
	}
}

export class ValidationError extends ClientError {
	constructor(message: string, code = 'VALIDATION_ERROR') {
		super(message, code, 400)
		this.name = 'ValidationError'
	}
}

export class NotFoundError extends ClientError {
	constructor(message: string, code = 'NOT_FOUND', data?: AppErrorData) {
		super(message, code, 404, data)
		this.name = 'NotFoundError'
	}
}

export class UnauthorizedError extends ClientError {
	constructor(message = 'Unauthorized', code = 'UNAUTHORIZED') {
		super(message, code, 401)
		this.name = 'UnauthorizedError'
	}
}

export class ForbiddenError extends ClientError {
	constructor(message = 'Forbidden', code = 'FORBIDDEN', data?: AppErrorData) {
		super(message, code, 403, data)
		this.name = 'ForbiddenError'
	}
}

export class ConflictError extends ClientError {
	constructor(message: string, code = 'CONFLICT', data?: AppErrorData) {
		super(message, code, 409, data)
		this.name = 'ConflictError'
	}
}

/** Outra requisição alterou os mesmos dados ao mesmo tempo. Dentro de `runInTransaction`, a transação é repetida antes. */
export class ConcurrentWriteError extends ConflictError {
	constructor(message = 'The data was changed by another request. Try again.') {
		super(message, 'CONCURRENT_WRITE')
		this.name = 'ConcurrentWriteError'
	}
}

export class TooManyRequestsError extends ClientError {
	readonly retryAfterSeconds?: number

	constructor(
		message = 'Too many requests. Try again later.',
		retryAfterSeconds?: number,
		code = 'RATE_LIMITED',
		data?: AppErrorData
	) {
		super(message, code, 429, data)
		this.name = 'TooManyRequestsError'
		this.retryAfterSeconds = retryAfterSeconds
	}
}

export class ServiceUnavailableError extends ClientError {
	constructor(message = 'Service unavailable') {
		super(message, 'SERVICE_UNAVAILABLE', 503)
		this.name = 'ServiceUnavailableError'
	}
}
