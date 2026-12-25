import * as React from 'react'
import { UploadQueue, type UploadFn, type UploadItem } from '@/lib/uploadQueue'

const EMPTY: readonly never[] = []

/** Fila de envios da tela. `upload` é fixado na primeira renderização. Sair da tela cancela o que não terminou. */
export function useUploadQueue<T>(upload: UploadFn<T>) {
	const [queue] = React.useState(() => new UploadQueue(upload))
	const items = React.useSyncExternalStore<readonly UploadItem<T>[]>(queue.subscribe, queue.getItems, () => EMPTY)

	React.useEffect(() => queue.clear, [queue])

	return { items, add: queue.add, remove: queue.remove, retry: queue.retry }
}
