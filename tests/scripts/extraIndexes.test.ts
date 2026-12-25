import { EXTRA_INDEXES, ensureIndexes } from '../../scripts/lib/extraIndexes.cjs'

const ttl = { collection: 'Coupon', name: 'Coupon_ttl', key: { expiresAt: 1 as const }, expireAfterSeconds: 0 }
const other = { collection: 'User', name: 'User_document_unique', key: { document: 1 as const }, unique: true }

const answer = (numIndexesBefore: number, numIndexesAfter: number) => ({ numIndexesBefore, numIndexesAfter, ok: 1 })

describe('ensureIndexes', () => {
	it('separa o que criou do que já existia', async () => {
		const $runCommandRaw = jest.fn().mockResolvedValueOnce(answer(1, 2)).mockResolvedValueOnce(answer(2, 2))

		await expect(ensureIndexes({ $runCommandRaw }, [ttl, other])).resolves.toEqual({
			created: ['Coupon.Coupon_ttl'],
			existing: ['User.User_document_unique'],
			failed: [],
		})
		expect($runCommandRaw).toHaveBeenCalledWith({
			createIndexes: 'Coupon',
			indexes: [{ name: 'Coupon_ttl', key: { expiresAt: 1 }, expireAfterSeconds: 0 }],
		})
	})

	it('uma falha não impede os outros, e o motivo não traz o valor repetido', async () => {
		const duplicated = new Error('Error code 11000 (DuplicateKey): dup key: { document: "123.456.789-00" }')
		const $runCommandRaw = jest.fn().mockRejectedValueOnce(duplicated).mockResolvedValueOnce(answer(1, 2))

		const { created, failed } = await ensureIndexes({ $runCommandRaw }, [other, ttl])

		expect(created).toEqual(['Coupon.Coupon_ttl'])
		expect(failed).toEqual([
			{ index: 'User.User_document_unique', reason: expect.stringContaining('valores repetidos') },
		])
		expect(failed[0].reason).not.toContain('123')
	})
})

it('cada índice extra tem nome próprio na coleção', () => {
	const names = EXTRA_INDEXES.map(({ collection, name }) => `${collection}.${name}`)
	expect(new Set(names).size).toBe(names.length)
})
