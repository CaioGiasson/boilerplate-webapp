import { NextResponse } from 'next/server'
import { pingDatabase } from '@/managers/Db.manager'
import LogManager from '@/managers/Log.manager'
import ApiPresenter from '@/utils/Api.presenter'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }
const DATABASE_TIMEOUT_MS = 3_000

/**
 * Pública, ao contrário de `/api/health*`: diz só o commit em execução e se o app consegue atender. O deploy e a release
 * leem `data.commit` para saber qual versão está no ar.
 */
export async function GET(): Promise<NextResponse> {
	const data = { commit: process.env.APP_COMMIT?.trim() || null }
	try {
		await pingDatabase(DATABASE_TIMEOUT_MS)
		return NextResponse.json(ApiPresenter.success('Ready', data), { headers: NO_STORE })
	} catch (error: unknown) {
		LogManager.error('Readiness check failed', error)
		return NextResponse.json(
			{ success: false, message: 'Not ready', code: 'NOT_READY', data },
			{ status: 503, headers: NO_STORE }
		)
	}
}
