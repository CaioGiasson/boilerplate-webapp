import { expect, test } from '@playwright/test'

test('fila de envio: dois por vez, falha isolada, tentar de novo e cancelar', async ({ page }) => {
	await page.goto('/pt/ds-components')
	const file = (name: string) => ({ name, mimeType: 'text/plain', buffer: Buffer.from('x') })
	await page
		.getByTestId('upload-list-demo')
		.setInputFiles([file('fail.txt'), file('b.txt'), file('c.txt'), file('d.txt')])

	const list = page.getByRole('list', { name: 'Uploads' })
	await expect(list.getByRole('progressbar')).toHaveCount(2)
	await expect(list.getByText('Queued')).toHaveCount(2)

	await page.getByRole('button', { name: 'Remove d.txt' }).click()
	await expect(list.getByRole('alert')).toHaveText('fail.txt: Upload failed')
	await expect(list.getByText('Uploaded', { exact: true })).toHaveCount(2)
	await expect(list.getByText('d.txt')).toHaveCount(0)

	await page.getByRole('button', { name: 'Retry fail.txt' }).click()
	await expect(list.getByRole('progressbar', { name: 'fail.txt' })).toBeVisible()
})
