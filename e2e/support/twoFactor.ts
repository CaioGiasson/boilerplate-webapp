import { expect, type APIRequestContext } from '@playwright/test'
import { totpCode, totpStep } from '../../src/utils/totp'
import { headersFor, json, register, type E2eUser } from './api'

export const currentCode = (secret: string) => totpCode(secret, totpStep()) as string

export async function post(request: APIRequestContext, user: E2eUser, path: string, data: unknown = {}) {
	return request.post(path, { headers: headersFor(user), data })
}

/** Cadastra, ativa o 2FA pelo fluxo real e devolve o segredo e os códigos de recuperação. */
export async function enableTwoFactor(request: APIRequestContext, user: E2eUser) {
	expect((await register(request, user)).status()).toBe(201)

	const setup = await post(request, user, '/api/v1/users/me/2fa/setup')
	expect(setup.status()).toBe(200)
	const { secret } = (await json<{ data: { secret: string; otpauthUri: string } }>(setup)).data

	const enabled = await post(request, user, '/api/v1/users/me/2fa/enable', { code: currentCode(secret) })
	expect(enabled.status()).toBe(200)
	const { recoveryCodes } = (await json<{ data: { recoveryCodes: string[] } }>(enabled)).data
	return { secret, recoveryCodes }
}
