'use client'

import * as React from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import Cropper, { type Area } from 'react-easy-crop'
import { Button } from '@/design-system/Button'
import { DialogFrame } from '@/design-system/DialogFrame'
import { AppSlider } from '@/design-system/Slider'

export type ImageCropModalProps = {
	open: boolean
	imageSrc: string | null
	aspect: number
	title: string
	confirmLabel: string
	cancelLabel: string
	zoomLabel: string
	onCancel: () => void
	onConfirm: (croppedAreaPixels: Area) => void
	confirmDisabled?: boolean
	'data-testid'?: string
}

/** Cada abertura e cada imagem começam sem recorte nem zoom: o conteúdo desmonta ao fechar e na troca da `key`. */
export function ImageCropModal({ open, imageSrc, ...props }: ImageCropModalProps) {
	if (!open || !imageSrc) return null
	return <CropDialog key={imageSrc} imageSrc={imageSrc} {...props} />
}

function CropDialog({
	imageSrc,
	aspect,
	title,
	confirmLabel,
	cancelLabel,
	zoomLabel,
	onCancel,
	onConfirm,
	confirmDisabled,
	'data-testid': testId = 'image-crop-modal',
}: Omit<ImageCropModalProps, 'open' | 'imageSrc'> & { imageSrc: string }) {
	const [crop, setCrop] = React.useState({ x: 0, y: 0 })
	const [zoom, setZoom] = React.useState(1)
	const [croppedPixels, setCroppedPixels] = React.useState<Area | null>(null)

	return (
		<DialogFrame open onOpenChange={(next) => !next && onCancel()} className="max-w-160" data-testid={testId}>
			<DialogPrimitive.Title className="border-b border-border px-4 py-3 text-sm font-medium">
				{title}
			</DialogPrimitive.Title>
			<div className="relative h-[min(50dvh,20rem)] w-full bg-muted">
				<Cropper
					image={imageSrc}
					crop={crop}
					zoom={zoom}
					aspect={aspect}
					onCropChange={setCrop}
					onZoomChange={setZoom}
					onCropComplete={(_area, croppedAreaPixels) => {
						setCroppedPixels(croppedAreaPixels)
					}}
				/>
			</div>
			<div className="space-y-3 px-4 py-3">
				<div className="space-y-1.5">
					<p className="text-xs text-muted-foreground">{zoomLabel}</p>
					<AppSlider
						min={1}
						max={3}
						step={0.01}
						value={[zoom]}
						onValueChange={(value) => setZoom(value[0] ?? 1)}
						aria-label={zoomLabel}
					/>
				</div>
				<div className="flex justify-end gap-2">
					<Button type="button" variant="outline" onClick={onCancel}>
						{cancelLabel}
					</Button>
					<Button
						type="button"
						disabled={confirmDisabled || !croppedPixels}
						data-testid={`${testId}-confirm`}
						onClick={() => {
							if (!croppedPixels) return
							onConfirm(croppedPixels)
						}}
					>
						{confirmLabel}
					</Button>
				</div>
			</div>
		</DialogFrame>
	)
}
