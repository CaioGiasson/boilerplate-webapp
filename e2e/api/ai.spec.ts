import { expect, test } from '@playwright/test'
import { readEventStream, type StreamedEvent } from '../../src/lib/readEventStream'
import { headersFor, newUser, register, type E2eUser } from '../support/api'
import { deleteE2eUsers, disconnectDb, findAiLogs, setFeatureFlag, spendAiTokens } from '../support/db'
import { E2E_BASE_URL } from '../support/env'

const ROUTE = `${E2E_BASE_URL}/api/v1/ai/summaries`

test.beforeAll(async () => {
	await setFeatureFlag('ai_enabled', true)
})

test.afterAll(async () => {
	await deleteE2eUsers()
	await disconnectDb()
})

test.describe('resumo em partes', () => {
	let user: E2eUser
	let cookie: string

	test.beforeEach(async ({ request }) => {
		user = newUser()
		expect((await register(request, user)).status()).toBe(201)
		const { cookies } = await request.storageState()
		cookie = cookies.map(({ name, value }) => `${name}=${value}`).join('; ')
	})

	/** `fetch` do Node, porque o cliente do Playwright só entrega a resposta inteira. */
	const summarize = (headers: Record<string, string> = {}, signal?: AbortSignal) =>
		fetch(ROUTE, {
			method: 'POST',
			headers: { ...headersFor(user), 'content-type': 'application/json', 'accept-encoding': 'gzip', ...headers },
			body: JSON.stringify({ text: 'Texto a resumir' }),
			signal,
		})

	test('os trechos chegam aos poucos, e o texto final fecha a resposta', async () => {
		const response = await summarize({ cookie })
		expect(response.status).toBe(200)
		expect(response.headers.get('content-encoding')).toBeNull()

		const events: Array<StreamedEvent & { at: number }> = []
		for await (const event of readEventStream(response)) events.push({ ...event, at: Date.now() })

		const deltas = events.filter(({ event }) => event === 'delta')
		expect(deltas.length).toBeGreaterThan(5)
		expect(deltas.at(-1)!.at - deltas[0].at).toBeGreaterThan(200)
		const text = deltas.map(({ data }) => (data as { text: string }).text).join('')
		expect(events.at(-1)).toMatchObject({ event: 'done', data: { summary: text } })
		expect(await findAiLogs(user.email)).toMatchObject([{ query: 'summarize', response: text }])
	})

	test('sair no meio interrompe a geração', async () => {
		const client = new AbortController()
		const response = await summarize({ cookie }, client.signal)
		await response.body!.getReader().read()
		client.abort()

		await expect.poll(async () => (await findAiLogs(user.email)).length).toBe(1)
		const [log] = await findAiLogs(user.email)
		expect(log.response).not.toContain('provedor de IA')
	})

	test('sem sessão, de outra origem ou com a cota gasta, a resposta é o erro de sempre', async () => {
		expect((await summarize()).status).toBe(401)
		expect((await summarize({ cookie, Origin: 'https://outro.example' })).status).toBe(403)

		await spendAiTokens(user.email, 100_000)
		const response = await summarize({ cookie })
		expect(response.status).toBe(429)
		expect(await response.json()).toMatchObject({ success: false, code: 'RATE_LIMITED' })
	})
})
