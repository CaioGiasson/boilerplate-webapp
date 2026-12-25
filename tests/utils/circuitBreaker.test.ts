import { CircuitBreaker, CircuitOpenError, CircuitState } from '@/utils/circuitBreaker'

describe('CircuitBreaker', () => {
	it('opens after consecutive failures and fails fast', async () => {
		const now = jest.fn(() => 0)
		const breaker = new CircuitBreaker('test-dep', {
			failureThreshold: 2,
			resetTimeoutMs: 10_000,
			now,
		})

		await expect(breaker.execute(async () => Promise.reject(new Error('fail')))).rejects.toThrow('fail')
		expect(breaker.getState()).toBe(CircuitState.Closed)

		await expect(breaker.execute(async () => Promise.reject(new Error('fail')))).rejects.toThrow('fail')
		expect(breaker.getState()).toBe(CircuitState.Open)

		await expect(breaker.execute(async () => 'ok')).rejects.toBeInstanceOf(CircuitOpenError)
	})

	it('closes again after success in half-open', async () => {
		let t = 0
		const now = jest.fn(() => t)
		const breaker = new CircuitBreaker('test-dep', {
			failureThreshold: 1,
			resetTimeoutMs: 1000,
			now,
		})

		await expect(breaker.execute(async () => Promise.reject(new Error('fail')))).rejects.toThrow('fail')
		expect(breaker.getState()).toBe(CircuitState.Open)

		t = 1000
		await expect(breaker.execute(async () => 'recovered')).resolves.toBe('recovered')
		expect(breaker.getState()).toBe(CircuitState.Closed)
	})

	it('conta a espera a partir da falha, não do início de uma chamada lenta', async () => {
		let t = 0
		const breaker = new CircuitBreaker('test-dep', { failureThreshold: 1, resetTimeoutMs: 1000, now: () => t })

		const slowFailure = breaker.execute(async () => {
			t = 5000
			throw new Error('timeout')
		})
		await expect(slowFailure).rejects.toThrow('timeout')

		t = 5999
		await expect(breaker.execute(async () => 'ok')).rejects.toBeInstanceOf(CircuitOpenError)
	})

	it('erro inconclusivo não zera a contagem nem fecha o circuito em teste', async () => {
		let t = 0
		const cancelled = new Error('cancelled')
		const breaker = new CircuitBreaker('test-dep', {
			failureThreshold: 2,
			resetTimeoutMs: 1000,
			now: () => t,
			isInconclusive: (error) => error === cancelled,
		})
		const failWith = (error: Error) => breaker.execute(async () => Promise.reject(error)).catch(() => undefined)

		await failWith(new Error('fail'))
		await failWith(cancelled)
		await failWith(new Error('fail'))
		expect(breaker.getState()).toBe(CircuitState.Open)

		t = 1000
		await failWith(cancelled)
		expect(breaker.getState()).toBe(CircuitState.HalfOpen)
	})

	it('erro que não é falha do serviço não abre o circuito', async () => {
		const breaker = new CircuitBreaker('test-dep', { failureThreshold: 1, isFailure: () => false })

		await expect(breaker.execute(async () => Promise.reject(new Error('400')))).rejects.toThrow('400')
		expect(breaker.getState()).toBe(CircuitState.Closed)
	})
})
