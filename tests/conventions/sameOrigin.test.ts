import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { NextRequest } from 'next/server'
import { requireAuth, requireAuthForDeletionDecision } from '@/middleware/auth.middleware'

jest.mock('@/managers/Db.manager', () => ({ getPrismaClient: () => ({}) }))
jest.mock('@/container/dependencies', () => ({
	getDependencies: () => new Proxy({}, { get: () => ({ run: useCaseRun }) }),
}))
jest.mock('@/middleware/auth.middleware', () => ({
	...jest.requireActual('@/middleware/auth.middleware'),
	requireAuth: jest.fn(),
	requireAuthForDeletionDecision: jest.fn(),
}))

const useCaseRun = jest.fn()
const MUTATIONS = ['POST', 'PUT', 'PATCH', 'DELETE'] as const

/** Chamadas de servidor para servidor: a credencial é a assinatura do corpo, não o cookie. */
const SIGNED_WEBHOOKS = ['src/app/api/v1/webhooks/stripe/route.ts']

const routes = execFileSync('git', ['ls-files', '-co', '--exclude-standard', 'src/app/*route.[jt]s*'], {
	encoding: 'utf8',
})
	.split('\n')
	.filter((file) => file && !SIGNED_WEBHOOKS.includes(file))
	.flatMap((file) => {
		const handlers = jest.requireActual<Record<string, unknown>>(path.resolve(file))
		return MUTATIONS.filter((method) => handlers[method]).map(
			(method) => [`${method} ${file}`, method, handlers[method]] as const
		)
	})

type Handler = (request: NextRequest, context: { params: Promise<Record<string, string>> }) => Promise<Response>

describe('origem das mutações', () => {
	it('encontra as rotas que gravam', () => {
		expect(routes.map(([label]) => label)).toContain('PATCH src/app/api/v1/users/[id]/password/route.ts')
	})

	// Com o cookie de sessão, outro site poderia gravar em nome da pessoa.
	it.each(routes)('%s recusa pedido de outro site antes de ler a sessão', async (_label, method, handler) => {
		const request = new NextRequest('http://localhost:3000/api/v1/x', {
			method,
			headers: { origin: 'https://outro-site.example', 'content-type': 'application/json' },
			body: '{}',
		})
		const params = Promise.resolve({ id: 'u1', sessionId: 's1' })

		const response = await (handler as Handler)(request, { params })

		expect(response.status).toBe(403)
		expect((await response.json()).message).toBe('Invalid origin')
		expect(requireAuth).not.toHaveBeenCalled()
		expect(requireAuthForDeletionDecision).not.toHaveBeenCalled()
		expect(useCaseRun).not.toHaveBeenCalled()
	})
})
