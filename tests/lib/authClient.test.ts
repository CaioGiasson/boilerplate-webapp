import { checkNicknameExists } from '@/lib/auth-client'

function respond(status: number, body: unknown) {
	const headers = new Headers()
	global.fetch = jest.fn().mockResolvedValue({ ok: status < 400, status, headers, json: async () => body })
}

describe('checkNicknameExists', () => {
	const originalFetch = global.fetch
	afterEach(() => {
		global.fetch = originalFetch
	})

	it('200 é ocupado e 404 é livre', async () => {
		respond(200, { success: true, message: 'ok', data: {} })
		await expect(checkNicknameExists('ana')).resolves.toBe(true)

		respond(404, { success: false, message: 'Nickname not found', code: 'NOT_FOUND' })
		await expect(checkNicknameExists('ana')).resolves.toBe(false)
	})

	it('outro erro chega com o código e o status da resposta', async () => {
		respond(429, { success: false, message: 'Too many requests', code: 'RATE_LIMITED' })
		await expect(checkNicknameExists('ana')).rejects.toMatchObject({ code: 'RATE_LIMITED', status: 429 })
	})
})
