export const JOB_STATUS = {
	PENDING: 'pending',
	RUNNING: 'running',
	SUCCEEDED: 'succeeded',
	FAILED: 'failed',
} as const

export type JobStatus = (typeof JOB_STATUS)[keyof typeof JOB_STATUS]

export const JOB_DEFAULT_MAX_ATTEMPTS = 5
/** Validade da trava de um job. O worker a renova a cada terço desse tempo enquanto o handler roda. */
export const JOB_DEFAULT_LOCK_SECONDS = 60
/** Depois disso a trava deixa de ser renovada: um handler preso não segura o job para sempre. */
export const JOB_MAX_RUN_SECONDS = 60 * 60
/** Execuções simultâneas de um mesmo tipo, por instância, para os tipos fora de `JOB_LIMITS`. */
export const JOB_DEFAULT_TYPE_LIMIT = 1
/** De quanto em quanto tempo o worker confere se as tarefas periódicas estão na fila. */
export const JOB_PERIODIC_CHECK_MS = 60_000
export const JOB_DEFAULT_POLL_INTERVAL_MS = 5_000

/** Backoff exponencial: 30 s, 1 min, 2 min, 4 min… até 1 h (com variação para não sincronizar tentativas). */
export const JOB_BACKOFF_BASE_SECONDS = 30
export const JOB_BACKOFF_MAX_SECONDS = 60 * 60

export const JOB_ERROR_MAX_LENGTH = 500

/** Retenção (job vencido sai no `retention-purge`): concluídos pouco tempo, falhos mais para diagnóstico. */
export const JOB_SUCCEEDED_RETENTION_DAYS_DEFAULT = 7
export const JOB_FAILED_RETENTION_DAYS_DEFAULT = 30
