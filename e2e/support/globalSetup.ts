import { clearLoginRestriction, disconnectDb, setFeatureFlag } from './db'

export default async function globalSetup(): Promise<void> {
	await clearLoginRestriction()
	// Aqui, e não no teste: o app guarda por 30 s o valor da primeira leitura.
	await setFeatureFlag('moderation_enabled', true)
	await disconnectDb()
}
