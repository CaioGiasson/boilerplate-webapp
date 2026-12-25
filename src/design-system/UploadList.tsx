'use client'

import * as React from 'react'
import { Check, RotateCcw, X } from 'lucide-react'
import { Icon } from '@/design-system/Icon'
import { IconButton } from '@/design-system/IconButton'

export type UploadListItem = {
	id: number
	name: string
	status: 'waiting' | 'uploading' | 'done' | 'failed'
	/** De 0 a 1. */
	progress: number
	errorMessage?: string
}

export type UploadListProps = {
	items: UploadListItem[]
	label: string
	waitingLabel: string
	doneLabel: string
	/** Nome acessível dos botões, com o nome do arquivo. */
	removeLabel: (name: string) => string
	retryLabel: (name: string) => string
	onRemove: (id: number) => void
	onRetry: (id: number) => void
}

/** Lista de envios com progresso, cancelar e tentar de novo. */
export function UploadList({
	items,
	label,
	waitingLabel,
	doneLabel,
	removeLabel,
	retryLabel,
	onRemove,
	onRetry,
}: UploadListProps) {
	const listRef = React.useRef<HTMLUListElement>(null)
	const done = items.filter((item) => item.status === 'done')

	return (
		<>
			<p role="status" aria-atomic={false} className="sr-only">
				{done.map((item) => (
					<span key={item.id}>{`${item.name}: ${doneLabel}`}</span>
				))}
			</p>
			{/* Continua na página quando vazia: recebe o foco do botão que some. */}
			<ul ref={listRef} tabIndex={-1} aria-label={label} className="flex w-full flex-col gap-2 outline-none">
				{items.map((item) => (
					<li key={item.id} className="flex items-center gap-2 rounded-md border border-border px-3 py-2">
						<div className="flex min-w-0 flex-1 flex-col gap-1">
							<span className="truncate text-sm" title={item.name}>
								{item.name}
							</span>
							{item.status === 'uploading' ? (
								<ProgressBar name={item.name} progress={item.progress} />
							) : (
								<span
									role={item.status === 'failed' ? 'alert' : undefined}
									className={
										item.status === 'failed'
											? 'text-xs text-destructive'
											: 'text-xs text-muted-foreground'
									}
								>
									{item.status === 'failed' && <span className="sr-only">{item.name}: </span>}
									{item.status === 'waiting' && waitingLabel}
									{item.status === 'done' && doneLabel}
									{item.status === 'failed' && item.errorMessage}
								</span>
							)}
						</div>
						{item.status === 'done' && <Icon icon={Check} className="shrink-0 text-emerald-500" />}
						{item.status === 'failed' && (
							<IconButton
								label={retryLabel(item.name)}
								onClick={() => {
									listRef.current?.focus()
									onRetry(item.id)
								}}
							>
								<Icon icon={RotateCcw} />
							</IconButton>
						)}
						<IconButton
							label={removeLabel(item.name)}
							onClick={() => {
								listRef.current?.focus()
								onRemove(item.id)
							}}
						>
							<Icon icon={X} />
						</IconButton>
					</li>
				))}
			</ul>
		</>
	)
}

function ProgressBar({ name, progress }: { name: string; progress: number }) {
	const percent = Math.round(progress * 100)
	return (
		<div
			role="progressbar"
			aria-label={name}
			aria-valuenow={percent}
			aria-valuemin={0}
			aria-valuemax={100}
			className="h-1.5 w-full overflow-hidden rounded-sm bg-foreground/25"
		>
			<div className="h-full bg-primary transition-[width]" style={{ width: `${percent}%` }} />
		</div>
	)
}
