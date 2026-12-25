const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i

/** O Prisma falha com 500 se receber um id fora deste formato: confira antes de consultar. */
export function isObjectId(value: unknown): value is string {
	return typeof value === 'string' && OBJECT_ID_PATTERN.test(value)
}
