/**
 * Sobe a demo, tira prints das telas de `scripts/lib/demoScreens.mjs` (desktop e celular, claro e escuro) e encerra.
 *
 * Uso: npm run demo:screenshots
 *      npm run demo:screenshots -- --screens=home,profile --viewports=mobile --themes=dark --locale=en --out=/tmp/prints
 *
 * Precisa do Chromium do Playwright (`npx playwright install chromium`) ou de um Chrome já instalado, apontado por
 * CHROMIUM_PATH. Guia: docs/operators/demo.md.
 */
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { chromium } from '@playwright/test'
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from './lib/demoData.mjs'
import { DEMO_SCREENS, DEMO_THEMES, DEMO_VIEWPORTS } from './lib/demoScreens.mjs'
import { demoPort, startDemo } from './lib/demoServer.mjs'
import { refuseIfProduction } from './lib/operator.mjs'

/** Aviso já dispensado: ele cobriria o rodapé de todos os prints (`CookieNotice.tsx`). */
const dismissCookieNotice = () => window.localStorage.setItem('app-cookie-notice-dismissed', '1')

/** O botão do `next dev` não faz parte do app. */
const HIDE_DEV_TOOLS = 'nextjs-portal { display: none !important; }'

function pick(name, raw, all) {
	if (!raw) return all
	const chosen = raw.split(',')
	const unknown = chosen.filter((value) => !all.includes(value))
	if (unknown.length > 0) throw new Error(`--${name}: não existe ${unknown.join(', ')}. Opções: ${all.join(', ')}.`)
	return chosen
}

function readOptions() {
	const { values } = parseArgs({
		options: {
			screens: { type: 'string' },
			viewports: { type: 'string' },
			themes: { type: 'string' },
			locale: { type: 'string', default: 'pt' },
			out: { type: 'string', default: 'demo-screenshots' },
		},
	})
	const names = DEMO_SCREENS.map(({ name }) => name)
	const chosen = pick('screens', values.screens, names)
	return {
		screens: DEMO_SCREENS.filter(({ name }) => chosen.includes(name)),
		viewports: pick('viewports', values.viewports, Object.keys(DEMO_VIEWPORTS)),
		themes: pick('themes', values.themes, DEMO_THEMES),
		locale: pick('locale', values.locale, ['pt', 'en', 'es'])[0],
		out: resolve(values.out),
	}
}

async function signIn(context, origin, account) {
	const response = await context.request.post(`${origin}/api/v1/auth/login`, {
		headers: { Origin: origin },
		data: { identifier: account.email, password: DEMO_PASSWORD },
	})
	if (!response.ok()) throw new Error(`Login de ${account.email} falhou: ${response.status()}`)
}

async function capture(context, origin, { screen, locale, file }) {
	const page = await context.newPage()
	const response = await page.goto(`${origin}/${locale}${screen.path}`, { waitUntil: 'networkidle' })
	if (!response?.ok()) throw new Error(`${screen.path} respondeu ${response?.status()}`)
	await page.addStyleTag({ content: HIDE_DEV_TOOLS })
	await page.screenshot({ path: file, fullPage: true, animations: 'disabled' })
	await page.close()
	console.log(file)
}

async function captureAll(browser, origin, { screens, viewports, themes, locale, out }) {
	for (const as of new Set(screens.map((screen) => screen.as))) {
		// Um login por conta, reaproveitado em todos os formatos: o app limita tentativas de login.
		const session = await browser.newContext()
		if (as) await signIn(session, origin, DEMO_ACCOUNTS[as])
		const storageState = await session.storageState()
		await session.close()

		for (const viewport of viewports) {
			for (const theme of themes) {
				const context = await browser.newContext({
					...DEMO_VIEWPORTS[viewport],
					colorScheme: theme,
					storageState,
				})
				await context.addInitScript(dismissCookieNotice)
				for (const screen of screens.filter((candidate) => candidate.as === as)) {
					const file = resolve(out, `${viewport}-${theme}`, `${screen.name}.png`)
					await capture(context, origin, { screen, locale, file })
				}
				await context.close()
			}
		}
	}
}

refuseIfProduction()

let browser
let demo
let failure
try {
	const options = readOptions()
	// Antes da demo: sem navegador, o erro aparece na hora e diz como instalar.
	browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
	demo = await startDemo({ port: demoPort() })
	await captureAll(browser, demo.origin, options)
} catch (error) {
	failure = error
}
await browser?.close()
await demo?.stop()
if (failure) {
	console.error(failure.message)
	if (failure.cause) console.error(String(failure.cause))
	process.exit(1)
}
