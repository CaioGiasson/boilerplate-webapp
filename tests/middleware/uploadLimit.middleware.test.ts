import { UploadSlots } from '@/middleware/uploadLimit.middleware'

/** Upload que só termina quando o teste manda. */
function heldUpload() {
	let finish!: () => void
	let fail!: (error: Error) => void
	const done = new Promise<void>((resolve, reject) => {
		finish = resolve
		fail = reject
	})
	return { upload: () => done, finish, fail }
}

const TOO_MANY = { statusCode: 429, retryAfterSeconds: 5 }
const instant = async () => 'ok'

describe('UploadSlots', () => {
	it('recusa o excedente do usuário, sem afetar outra pessoa', async () => {
		const slots = new UploadSlots(1, 10)
		const first = heldUpload()
		const running = slots.run('ana', first.upload)

		await expect(slots.run('ana', instant)).rejects.toMatchObject(TOO_MANY)
		await expect(slots.run('bia', instant)).resolves.toBe('ok')

		first.finish()
		await running
		await expect(slots.run('ana', instant)).resolves.toBe('ok')
	})

	it('recusa o excedente do processo, de qualquer pessoa', async () => {
		const slots = new UploadSlots(2, 2)
		const held = [heldUpload(), heldUpload()]
		const running = [slots.run('ana', held[0].upload), slots.run('bia', held[1].upload)]

		await expect(slots.run('caio', instant)).rejects.toMatchObject(TOO_MANY)

		held.forEach(({ finish }) => finish())
		await Promise.all(running)
		await expect(slots.run('caio', instant)).resolves.toBe('ok')
	})

	it('libera a vaga quando o upload falha', async () => {
		const slots = new UploadSlots(1, 1)
		const broken = heldUpload()
		const running = slots.run('ana', broken.upload)
		broken.fail(new Error('Spaces fora do ar'))

		await expect(running).rejects.toThrow('Spaces fora do ar')
		await expect(slots.run('ana', instant)).resolves.toBe('ok')
	})
})
