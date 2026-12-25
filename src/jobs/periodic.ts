import { createHash } from 'node:crypto'
import type { JobHandlerContext } from '@/jobs/types'

export type PeriodicJob = {
	/** Espera entre o fim de uma execução e o começo da seguinte. */
	everySeconds: number
	run: (context: JobHandlerContext) => Promise<void>
}

/** Nome → tarefa. O nome vira dado persistido: renomear cria outra tarefa. */
export type PeriodicJobs = Record<string, PeriodicJob>

/**
 * Id fixo do registro da tarefa em `Job`. Como `_id` é único, instâncias que iniciam juntas não criam a tarefa em dobro,
 * e a trava desse único registro garante um executor por vez.
 */
export function periodicJobId(name: string): string {
	return createHash('sha256').update(`periodic:${name}`).digest('hex').slice(0, 24)
}
