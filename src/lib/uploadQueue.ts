import { UPLOADS_PER_USER } from '@/constants/uploadLimits'

export type UploadItem<T> = {
	id: number
	file: File
	status: 'waiting' | 'uploading' | 'done' | 'failed'
	/** De 0 a 1. */
	progress: number
	result?: T
	error?: unknown
}

export type UploadFn<T> = (
	file: File,
	options: { onProgress: (fraction: number) => void; signal: AbortSignal }
) => Promise<T>

/** Fila de envios: poucos por vez, e a falha de um não para os outros. Em telas, use `useUploadQueue`. */
export class UploadQueue<T> {
	private items: readonly UploadItem<T>[] = []
	private readonly running = new Map<number, AbortController>()
	private readonly listeners = new Set<() => void>()
	private lastId = 0

	constructor(
		private readonly upload: UploadFn<T>,
		private readonly concurrency = UPLOADS_PER_USER
	) {}

	getItems = () => this.items

	subscribe = (listener: () => void) => {
		this.listeners.add(listener)
		return () => void this.listeners.delete(listener)
	}

	add = (files: File[]): void => {
		const added = files.map((file) => ({ id: ++this.lastId, file, status: 'waiting' as const, progress: 0 }))
		this.setItems([...this.items, ...added])
		this.startNext()
	}

	/** Tira da lista; se estiver enviando, cancela. */
	remove = (id: number): void => {
		this.setItems(this.items.filter((item) => item.id !== id))
		this.running.get(id)?.abort()
	}

	retry = (id: number): void => {
		if (this.items.find((item) => item.id === id)?.status !== 'failed') return
		this.update(id, { status: 'waiting', progress: 0, error: undefined })
		this.startNext()
	}

	clear = (): void => {
		this.setItems([])
		for (const controller of this.running.values()) controller.abort()
	}

	private startNext(): void {
		while (this.running.size < this.concurrency) {
			const next = this.items.find((item) => item.status === 'waiting')
			if (!next) return
			void this.run(next)
		}
	}

	private async run({ id, file }: UploadItem<T>): Promise<void> {
		const controller = new AbortController()
		this.running.set(id, controller)
		this.update(id, { status: 'uploading' })
		try {
			const onProgress = (progress: number) => this.update(id, { progress })
			const result = await this.upload(file, { onProgress, signal: controller.signal })
			this.update(id, { status: 'done', progress: 1, result })
		} catch (error) {
			this.update(id, { status: 'failed', error })
		} finally {
			// Só aqui, e não ao cancelar: até a chamada terminar, ela ocupa uma vaga também no servidor.
			this.running.delete(id)
			this.startNext()
		}
	}

	private update(id: number, change: Partial<UploadItem<T>>): void {
		this.setItems(this.items.map((item) => (item.id === id ? { ...item, ...change } : item)))
	}

	private setItems(items: readonly UploadItem<T>[]): void {
		this.items = items
		for (const listener of this.listeners) listener()
	}
}
