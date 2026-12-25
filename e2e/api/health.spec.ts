import { networkInterfaces } from 'node:os'
import { expect, test } from '@playwright/test'
import { E2E_PORT } from '../support/env'

const LOCAL = `http://127.0.0.1:${E2E_PORT}`
const PATHS = ['/api/health', '/api/health/database']
const THROUGH_PROXY: Record<string, string>[] = [
	{ 'x-forwarded-for': '203.0.113.10' },
	{ 'x-forwarded-for': '127.0.0.1' },
	{ host: 'evil.example' },
	{ 'x-forwarded-proto': 'https', 'x-app-local-request': 'true' },
]

test.describe('acesso ao healthcheck no servidor construído', () => {
	for (const path of PATHS) {
		test(`${path} responde a quem está na própria máquina`, async ({ request }) => {
			expect((await request.get(`${LOCAL}${path}`)).status()).toBe(200)
		})

		test(`${path} é 404 através de proxy ou com outro Host, mesmo com o IP local ou a marca forjados`, async ({
			request,
		}) => {
			for (const headers of THROUGH_PROXY) {
				expect((await request.get(`${LOCAL}${path}`, { headers })).status()).toBe(404)
			}
		})

		test(`${path} é 404 para conexão de fora, mesmo dizendo ser localhost`, async ({ request }) => {
			const address = Object.values(networkInterfaces())
				.flat()
				.find((item) => item?.family === 'IPv4' && !item.internal)?.address
			if (process.env.CI) expect(address).toBeDefined()
			test.skip(!address, 'sem interface de rede externa nesta máquina')

			const response = await request.get(`http://${address}:${E2E_PORT}${path}`, {
				headers: { host: 'localhost', 'x-app-local-request': 'true' },
			})
			expect(response.status()).toBe(404)
		})
	}
})
