export type IdleDeadline = {
	/** Dispara quando passa `ms` sem `restart`. */
	readonly signal: AbortSignal
	restart(): void
	stop(): void
}

/** Prazo que recomeça a cada sinal de vida: limita o silêncio, não a duração total. */
export function createIdleDeadline(ms: number): IdleDeadline {
	const controller = new AbortController()
	const timer = setTimeout(() => controller.abort(new DOMException('Idle for too long', 'TimeoutError')), ms)
	return {
		signal: controller.signal,
		restart: () => void timer.refresh(),
		stop: () => clearTimeout(timer),
	}
}
