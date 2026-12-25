/**
 * Sobe só os serviços simulados (e-mail, imagens, Google e IA). Os testes E2E usam este comando.
 *
 * Uso: node scripts/fake-services.mjs <porta>
 */
import { createRequire } from 'node:module'
import { refuseIfProduction } from './lib/operator.mjs'

const { startFakeServices } = createRequire(import.meta.url)('./lib/fakeServices.cjs')

refuseIfProduction()
const { origin } = await startFakeServices({ port: Number(process.argv[2] ?? 3111) })
console.log(`Serviços simulados em ${origin}`)
