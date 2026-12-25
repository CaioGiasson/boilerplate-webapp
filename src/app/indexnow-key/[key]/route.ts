import { getIndexNowKey } from '@/config/env'

type RouteContext = { params: Promise<{ key: string }> }

/** Prova de posse do IndexNow, servida em `/<chave>.txt` (rewrite no `next.config.ts`). A chave não é segredo. */
export async function GET(_request: Request, { params }: RouteContext): Promise<Response> {
	const { key } = await params
	const configured = getIndexNowKey()
	if (!configured || key !== configured) return new Response('Not found', { status: 404 })
	return new Response(configured, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
}
