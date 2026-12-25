import { request as httpRequest, type ClientRequest } from 'node:http'
import { expect, test } from '@playwright/test'
import { deleteE2eUsers, disconnectDb } from '../support/db'
import { headersFor, json, newUser, register } from '../support/api'
import { E2E_BASE_URL } from '../support/env'

test.afterAll(async () => {
	await deleteE2eUsers()
	await disconnectDb()
})

test('upload em excesso recebe 429, e quem desiste no meio libera a vaga', async ({ request }) => {
	const user = newUser()
	const registered = await register(request, user)
	const { data } = await json<{ data: { user: { id: string } } }>(registered)
	const path = `/api/v1/users/${data.user.id}/photo`
	const { cookies } = await request.storageState()
	const cookie = cookies.map(({ name, value }) => `${name}=${value}`).join('; ')

	/** Começa a enviar e para no meio, com a vaga ocupada. */
	const stalled: ClientRequest[] = [1, 2].map(() => {
		const upload = httpRequest(`${E2E_BASE_URL}${path}`, {
			method: 'PATCH',
			headers: { ...headersFor(user), cookie, 'content-type': 'application/json', 'content-length': '1000' },
		})
		upload.on('error', () => undefined)
		upload.write('{"image":"')
		return upload
	})
	const send = () => request.patch(path, { headers: headersFor(user), data: { image: 'não é imagem' } })

	await expect.poll(async () => (await send()).status()).toBe(429)
	expect((await send()).headers()['retry-after']).toBe('5')

	stalled.forEach((upload) => upload.destroy())
	await expect.poll(async () => (await send()).status()).toBe(400)
})
