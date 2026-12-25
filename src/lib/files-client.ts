import { ApiClientError, fetchApi, parseApiResponse } from '@/lib/api-error'

type AuthorizedUpload = { fileId: string; uploadUrl: string; headers: Record<string, string>; expiresAt: string }

/** `url` é assinada e vence em minutos: guarde o `id`. */
export type UploadedFile = { id: string; url: string; mimeType: string; sizeBytes: number }

export type UploadFileOptions = {
	/** De 0 a 1. */
	onProgress?: (fraction: number) => void
	signal?: AbortSignal
}

/** Envia o arquivo direto ao armazenamento, sem passar pelo servidor. Tipos aceitos em `constants/directUpload.ts`. */
export async function uploadFile(file: File, options: UploadFileOptions = {}): Promise<UploadedFile> {
	try {
		return await sendFile(file, options)
	} catch (error) {
		throw options.signal?.aborted ? aborted() : error
	}
}

const aborted = () => new ApiClientError('Upload cancelled', 'ABORTED', 'generic')

async function sendFile(file: File, { onProgress, signal }: UploadFileOptions): Promise<UploadedFile> {
	const authorized = await postWhenAllowed('/api/v1/files/uploads', {
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ mimeType: file.type, sizeBytes: file.size }),
		signal,
	})
	const { upload } = await parseApiResponse<{ upload: AuthorizedUpload }>(authorized)

	const url = `/api/v1/files/uploads/${upload.fileId}`
	try {
		await putFile(file, upload, { onProgress, signal })
		return await completeUpload(`${url}/complete`, signal)
	} catch (error) {
		// Sem isto, o tamanho fica reservado na cota por 1 hora. `keepalive` porque a pessoa pode estar saindo da página.
		void fetch(url, { method: 'DELETE', credentials: 'include', keepalive: true }).catch(() => undefined)
		throw error
	}
}

const COMPLETE_RETRY_MS = [2_000, 5_000]

/** Repete a confirmação que se perdeu: o servidor pode já ter publicado, e recomeçar o envio duplicaria o arquivo. */
async function completeUpload(url: string, signal?: AbortSignal): Promise<UploadedFile> {
	for (let attempt = 0; ; attempt += 1) {
		try {
			const response = await postWhenAllowed(url, { signal })
			return (await parseApiResponse<{ file: UploadedFile }>(response)).file
		} catch (error) {
			const lost = error instanceof ApiClientError && (error.kind === 'network' || error.kind === 'server')
			if (!lost || attempt === COMPLETE_RETRY_MS.length) throw error
			await sleep(COMPLETE_RETRY_MS[attempt], signal)
		}
	}
}

const MAX_WAIT_SECONDS = 60
const MAX_WAITS = 3

/** Num lote grande, o limite por minuto do servidor chega: espera o que ele pede (`Retry-After`) e repete. */
export async function postWhenAllowed(url: string, init: RequestInit): Promise<Response> {
	for (let waits = 0; ; waits += 1) {
		const response = await fetchApi(url, { ...init, method: 'POST', credentials: 'include' })
		if (response.status !== 429 || waits === MAX_WAITS) return response
		const seconds = Number(response.headers.get('Retry-After'))
		if (!(seconds > 0 && seconds <= MAX_WAIT_SECONDS)) return response
		await sleep(seconds * 1000, init.signal)
	}
}

function sleep(ms: number, signal?: AbortSignal | null): Promise<void> {
	return new Promise((resolve, reject) => {
		if (signal?.aborted) return reject(aborted())
		const cancel = () => {
			clearTimeout(timer)
			reject(aborted())
		}
		const timer = setTimeout(() => {
			signal?.removeEventListener('abort', cancel)
			resolve()
		}, ms)
		signal?.addEventListener('abort', cancel, { once: true })
	})
}

/** `XMLHttpRequest` porque o `fetch` não informa o progresso do envio. */
function putFile(file: File, upload: AuthorizedUpload, { onProgress, signal }: UploadFileOptions): Promise<void> {
	return new Promise((resolve, reject) => {
		const request = new XMLHttpRequest()
		const abort = () => request.abort()
		if (signal?.aborted) return reject(aborted())

		request.open('PUT', upload.uploadUrl)
		for (const [name, value] of Object.entries(upload.headers)) request.setRequestHeader(name, value)
		request.upload.onprogress = (event) => {
			if (event.lengthComputable) onProgress?.(event.loaded / event.total)
		}
		request.onload = () =>
			request.status >= 200 && request.status < 300
				? resolve()
				: reject(new ApiClientError('Upload failed', 'STORAGE_REFUSED', 'server', request.status))
		request.onerror = () => reject(new ApiClientError('Network error', 'NETWORK', 'network'))
		request.onabort = () => reject(aborted())
		request.onloadend = () => signal?.removeEventListener('abort', abort)
		signal?.addEventListener('abort', abort)
		request.send(file)
	})
}
