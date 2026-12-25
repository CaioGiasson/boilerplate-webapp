/**
 * Serviços externos simulados, em memória, só na própria máquina: e-mail (Brevo) com caixa de entrada, armazenamento de
 * imagens (S3), login do Google, IA (Anthropic e OpenAI), captcha (Turnstile) e pagamentos (Stripe). Usado
 * por `npm run demo` e pelos testes E2E. Guia: docs/operators/demo.md.
 */
const { createHash } = require('node:crypto')
const http = require('node:http')
const { createFakeStripe } = require('./fakeStripe.cjs')

const HOST = '127.0.0.1'
const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]'])
const MAX_BODY_BYTES = 30 * 1024 * 1024

const isLocalUrl = (value) => URL.canParse(value) && LOOPBACK_HOSTNAMES.has(new URL(value).hostname)

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)

const linkify = (escaped) => escaped.replace(/https?:\/\/[^\s<]+/g, (url) => `<a href="${url}">${url}</a>`)

const page = (title, body) => `<!doctype html><html lang="pt-BR"><meta charset="utf-8">
<meta name="viewport" content="width=device-width"><title>${title}</title>
<style>body{font:16px/1.5 system-ui;max-width:46rem;margin:2rem auto;padding:0 1rem;color-scheme:light dark}
article{border:1px solid #8886;border-radius:8px;padding:1rem;margin:1rem 0}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit}
iframe{width:100%;height:34rem;border:0;margin:1rem 0;color-scheme:light}h2{font-size:1rem;margin:0}small{opacity:.7}</style><h1>${title}</h1>${body}</html>`

function mailboxPage(messages) {
	if (messages.length === 0)
		return page('E-mails da demo', '<p>Nenhum e-mail ainda. Os que o app enviar aparecem aqui.</p>')
	const items = messages.map(
		(message) =>
			`<article><h2>${escapeHtml(message.subject)}</h2><small>Para ${escapeHtml(message.to.join(', '))}, ${escapeHtml(message.sentAt)}</small>` +
			(message.html &&
				`<iframe sandbox="allow-popups allow-popups-to-escape-sandbox" srcdoc="${escapeHtml(message.html)}"></iframe>`) +
			`<details${message.html ? '' : ' open'}><summary>Texto simples</summary><pre>${linkify(escapeHtml(message.text))}</pre></details></article>`
	)
	return page('E-mails da demo', items.join(''))
}

function googlePage(params, accounts) {
	const hidden = ['redirect_uri', 'state']
		.map((name) => `<input type="hidden" name="${name}" value="${escapeHtml(params.get(name) ?? '')}">`)
		.join('')
	const buttons = accounts
		.map((email) => `<p><button name="email" value="${escapeHtml(email)}">${escapeHtml(email)}</button></p>`)
		.join('')
	return page(
		'Google simulado',
		`<p>Escolha a conta que o Google devolveria ao app.</p>` +
			(buttons && `<form action="/google/choose">${hidden}${buttons}</form>`) +
			`<form action="/google/choose">${hidden}<label>Outro e-mail <input name="email" type="email" required></label> <button>Continuar</button></form>`
	)
}

/** Como o Turnstile: `ok:<ação>:<qualquer coisa>` vale uma vez; o resto é recusado. */
function siteverify(params, usedTokens) {
	const token = params.get('response') ?? ''
	const [status, action] = token.split(':')
	if (status !== 'ok') return { success: false, 'error-codes': ['invalid-input-response'] }
	if (usedTokens.has(token)) return { success: false, 'error-codes': ['timeout-or-duplicate'] }
	usedTokens.add(token)
	return { success: true, action, 'error-codes': [] }
}

/** Só devolve o navegador para um app desta máquina. */
function googleRedirect(params) {
	const target = params.get('redirect_uri') ?? ''
	const email = params.get('email')?.trim()
	if (!email || !isLocalUrl(target)) return null
	const url = new URL(target)
	url.searchParams.set('code', Buffer.from(email).toString('base64url'))
	url.searchParams.set('state', params.get('state') ?? '')
	return url.toString()
}

function googleUser(authorization) {
	const email = Buffer.from((authorization ?? '').replace(/^Bearer /, ''), 'base64url').toString()
	return { sub: `demo-${email}`, email, email_verified: true, name: email.split('@')[0] }
}

const AI_ANSWER = 'Resposta simulada: a demo não chama nenhum provedor de IA.'
const AI_WORD_DELAY_MS = 40

function anthropicMessage({ model }) {
	return {
		id: 'msg_demo',
		type: 'message',
		role: 'assistant',
		model,
		content: [{ type: 'text', text: AI_ANSWER }],
		stop_reason: 'end_turn',
		stop_sequence: null,
		usage: { input_tokens: 1, output_tokens: 1 },
	}
}

function chatCompletion({ model }) {
	return {
		id: 'chatcmpl-demo',
		object: 'chat.completion',
		created: Math.floor(Date.now() / 1000),
		model,
		choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: AI_ANSWER } }],
		usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
	}
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Entrega a resposta palavra por palavra, no formato de eventos de cada fornecedor. */
async function streamAnswer(response, { start = [], delta, end }) {
	response.writeHead(200, { 'content-type': 'text/event-stream' })
	const write = (event) =>
		response.write(`${event.type ? `event: ${event.type}\n` : ''}data: ${JSON.stringify(event)}\n\n`)
	start.forEach(write)
	for (const word of AI_ANSWER.match(/\S+\s*/g)) {
		if (response.destroyed) return
		write(delta(word))
		await delay(AI_WORD_DELAY_MS)
	}
	end.forEach(write)
	response.end()
}

function streamAnthropic(response, { model }) {
	return streamAnswer(response, {
		start: [
			{ type: 'message_start', message: { ...anthropicMessage({ model }), content: [], stop_reason: null } },
			{ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
		],
		delta: (text) => ({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }),
		end: [
			{ type: 'content_block_stop', index: 0 },
			{ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } },
			{ type: 'message_stop' },
		],
	})
}

function streamOpenAi(response, { model }) {
	const { usage, created, id } = chatCompletion({ model })
	const chunk = (fields) => ({ id, object: 'chat.completion.chunk', created, model, choices: [], ...fields })
	return streamAnswer(response, {
		delta: (content) => chunk({ choices: [{ index: 0, delta: { content }, finish_reason: null }] }),
		end: [chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }), chunk({ usage })],
	})
}

async function readBody(request) {
	const chunks = []
	let size = 0
	for await (const chunk of request) {
		size += chunk.length
		if (size > MAX_BODY_BYTES) throw new Error('Corpo grande demais para os serviços simulados')
		chunks.push(chunk)
	}
	return Buffer.concat(chunks)
}

function send(response, status, body, headers = {}) {
	const json = typeof body === 'object' && !Buffer.isBuffer(body)
	response.writeHead(status, {
		'content-type': json ? 'application/json' : 'text/html; charset=utf-8',
		'cache-control': 'no-store',
		...headers,
	})
	response.end(json ? JSON.stringify(body) : body)
}

/** O envio direto sai do navegador, de outra origem. O bucket real responde isto depois de `npm run spaces:cors`. */
const STORAGE_CORS = {
	'access-control-allow-origin': '*',
	'access-control-allow-methods': 'PUT',
	'access-control-allow-headers': 'content-type',
}

const etagOf = (body) => `"${createHash('md5').update(body).digest('hex')}"`

function copyObject(request, response, key, objects) {
	const source = objects.get(`/${decodeURIComponent(request.headers['x-amz-copy-source']).replace(/^\//, '')}`)
	if (!source) return send(response, 404, '')
	const expected = request.headers['x-amz-copy-source-if-match']
	if (expected && expected !== etagOf(source.body)) return send(response, 412, '')
	objects.set(key, { body: source.body, contentType: request.headers['content-type'] ?? source.contentType })
	return send(response, 200, `<CopyObjectResult><ETag>${etagOf(source.body)}</ETag></CopyObjectResult>`, {
		'content-type': 'application/xml',
	})
}

/** `/bucket/chave`, sem conferir assinatura. O que o app não usa responde 501, para a falta aparecer. */
function handleStorage(request, response, url, body, objects) {
	const key = decodeURIComponent(url.pathname)
	const isBucket = /^\/[^/]+\/?$/.test(key)
	if (request.method === 'HEAD' && isBucket) return send(response, 200, '')
	if (isBucket || (request.method === 'PUT' && url.search && !url.searchParams.has('x-id'))) {
		return send(response, 501, 'Operação de armazenamento não simulada')
	}

	if (request.method === 'OPTIONS') return send(response, 200, '', STORAGE_CORS)
	if (request.method === 'PUT' && request.headers['x-amz-copy-source']) {
		return copyObject(request, response, key, objects)
	}
	if (request.method === 'PUT') {
		objects.set(key, { body, contentType: request.headers['content-type'] ?? 'application/octet-stream' })
		return send(response, 200, '', STORAGE_CORS)
	}
	if (request.method === 'DELETE') {
		objects.delete(key)
		return send(response, 204, '')
	}
	const object = objects.get(key)
	if (!object) return send(response, 404, 'Arquivo não encontrado')
	const range = /^bytes=0-(\d+)$/.exec(request.headers.range ?? '')
	if (range) {
		const part = object.body.subarray(0, Number(range[1]) + 1)
		return send(response, 206, part, {
			'content-type': object.contentType,
			'content-range': `bytes 0-${part.length - 1}/${object.body.length}`,
			etag: etagOf(object.body),
		})
	}
	return send(response, 200, request.method === 'HEAD' ? '' : object.body, {
		'content-type': object.contentType,
		'content-length': object.body.length,
	})
}

/**
 * @param {{ port?: number, googleAccounts?: string[] }} [options] `port` 0 escolhe uma porta livre.
 * @returns {Promise<{ origin: string, messages: object[], close: () => Promise<void> }>}
 */
async function startFakeServices({ port = 0, googleAccounts = [] } = {}) {
	const messages = []
	const objects = new Map()
	const usedCaptchaTokens = new Set()
	const handleStripe = createFakeStripe({ escapeHtml, page, isLocalUrl })

	async function handle(request, response) {
		const url = new URL(request.url, `http://${request.headers.host ?? HOST}`)
		const body = await readBody(request)

		switch (`${request.method} ${url.pathname}`) {
			case 'GET /':
				return send(response, 200, mailboxPage(messages))
			case 'GET /messages':
				return send(response, 200, messages)
			case 'POST /v3/smtp/email': {
				const mail = JSON.parse(body.toString())
				messages.unshift({
					to: mail.to.map(({ email }) => email),
					subject: mail.subject,
					text: mail.textContent ?? '',
					html: mail.htmlContent ?? '',
					sentAt: new Date().toISOString(),
				})
				return send(response, 201, { messageId: `<demo-${messages.length}@localhost>` })
			}
			case 'GET /google/authorize':
				return send(response, 200, googlePage(url.searchParams, googleAccounts))
			case 'GET /google/choose': {
				const location = googleRedirect(url.searchParams)
				return location ? send(response, 302, '', { location }) : send(response, 400, 'Pedido inválido')
			}
			case 'POST /google/token':
				return send(response, 200, { access_token: new URLSearchParams(body.toString()).get('code') })
			case 'GET /google/userinfo':
				return send(response, 200, googleUser(request.headers.authorization))
			case 'POST /turnstile/siteverify':
				return send(response, 200, siteverify(new URLSearchParams(body.toString()), usedCaptchaTokens))
			case 'POST /anthropic/v1/messages': {
				const payload = JSON.parse(body.toString())
				return payload.stream
					? streamAnthropic(response, payload)
					: send(response, 200, anthropicMessage(payload))
			}
			case 'POST /openai/v1/chat/completions': {
				const payload = JSON.parse(body.toString())
				return payload.stream ? streamOpenAi(response, payload) : send(response, 200, chatCompletion(payload))
			}
			default: {
				const answer = await handleStripe(request, url, body)
				if (answer) return send(response, answer.status, answer.body, answer.headers)
				return handleStorage(request, response, url, body, objects)
			}
		}
	}

	const server = http.createServer((request, response) => {
		handle(request, response).catch((error) => send(response, 500, { error: String(error) }))
	})
	await new Promise((resolve, reject) => {
		server.once('error', reject)
		server.listen(port, HOST, resolve)
	})

	return {
		origin: `http://${HOST}:${server.address().port}`,
		messages,
		close: () =>
			new Promise((resolve) => {
				server.close(() => resolve())
				server.closeAllConnections()
			}),
	}
}

module.exports = { startFakeServices }
