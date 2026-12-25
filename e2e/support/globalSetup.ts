import { clearLoginRestriction, disconnectDb } from './db'

export default async function globalSetup(): Promise<void> {
	await clearLoginRestriction()
	await disconnectDb()
}
