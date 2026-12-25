'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { DIRECT_UPLOAD_TYPES } from '@/constants/directUpload'
import { FileDropzone } from '@/design-system/FileDropzone'
import { UploadList } from '@/design-system/UploadList'
import { useUploadQueue } from '@/hooks/useUploadQueue'
import { ApiClientError } from '@/lib/api-error'
import { uploadFile, type UploadedFile } from '@/lib/files-client'
import type { UploadFn } from '@/lib/uploadQueue'

const NO_FILES: File[] = []

type FileUploaderProps = {
	/** Chamado a cada arquivo publicado. Guarde o `id`. */
	onUploaded: (file: UploadedFile) => void
}

/** Envio de vários arquivos direto ao armazenamento, com fila. */
export function FileUploader({ onUploaded }: FileUploaderProps) {
	const t = useTranslations('files')
	const tApiError = useTranslations('apiError')
	const onUploadedRef = React.useRef(onUploaded)
	React.useEffect(() => {
		onUploadedRef.current = onUploaded
	})

	const upload: UploadFn<UploadedFile> = async (file, options) => {
		const uploaded = await uploadFile(file, options)
		// Fora da promessa: um erro da tela não pode marcar como falho o que já foi publicado.
		queueMicrotask(() => onUploadedRef.current(uploaded))
		return uploaded
	}
	const { items, add, remove, retry } = useUploadQueue(upload)

	const messageOf = (error: unknown): string => {
		const code = error instanceof ApiClientError ? error.code : ''
		if (code === 'STORAGE_QUOTA_EXCEEDED') return t('quotaExceeded')
		if (code === 'UPLOAD_REJECTED' || code === 'VALIDATION_ERROR') return t('rejected')
		return tApiError(error instanceof ApiClientError ? error.kind : 'generic')
	}

	return (
		<div className="flex w-full flex-col gap-3">
			<FileDropzone
				files={NO_FILES}
				onFilesChange={add}
				accept={Object.keys(DIRECT_UPLOAD_TYPES).join(',')}
				emptyLabel={t('choose')}
				hint={t('hint')}
			/>
			<UploadList
				items={items.map(({ id, file, status, progress, error }) => ({
					id,
					name: file.name,
					status,
					progress,
					errorMessage: status === 'failed' ? messageOf(error) : undefined,
				}))}
				label={t('list')}
				waitingLabel={t('waiting')}
				doneLabel={t('done')}
				removeLabel={(name) => t('remove', { name })}
				retryLabel={(name) => t('retry', { name })}
				onRemove={remove}
				onRetry={retry}
			/>
		</div>
	)
}
