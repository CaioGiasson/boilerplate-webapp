/**
 * Stripe simulada, em memória: só o que `src/services/Billing/Stripe.service.ts` usa, com página de pagamento e painel
 * para confirmar Pix, abrir contestação e devolver um reembolso. Assinaturas: `fakeStripeSubscriptions.cjs`. Guia: docs/operators/billing.md.
 */
const { createHmac, randomBytes } = require('node:crypto')
const { createFakeSubscriptions } = require('./fakeStripeSubscriptions.cjs')

/** Não é segredo: só vale contra esta Stripe simulada. */
const FAKE_STRIPE_WEBHOOK_SECRET = 'whsec_demo'
const WEBHOOK_PATH = '/api/v1/webhooks/stripe'

const newId = (prefix) => `${prefix}_${randomBytes(8).toString('hex')}`
const now = () => Math.floor(Date.now() / 1000)

class StripeRefusal extends Error {
	constructor(message, code) {
		super(message)
		this.code = code
	}
}

/** `a[b][0][c]=1` → objeto. Os índices viram chaves, o que basta aqui. */
function parseForm(body) {
	const result = {}
	for (const [path, value] of new URLSearchParams(body.toString())) {
		const keys = path.split(/[[\]]+/).filter(Boolean)
		const last = keys.pop()
		let node = result
		for (const key of keys) node = node[key] ??= {}
		node[last] = value
	}
	return result
}

const isValid = ({ status }) => status === 'succeeded'

/** O que cada botão faz com um pagamento, e o evento que a Stripe enviaria. */
const ACTIONS = {
	card: { label: 'Pagar com cartão', event: 'checkout.session.completed', from: 'open', run: pay },
	pix: {
		label: 'Pagar com Pix (confirma depois)',
		event: 'checkout.session.completed',
		from: 'open',
		run: ({ session, intent }) => {
			session.status = 'complete'
			intent.status = 'processing'
		},
	},
	pix_paid: {
		label: 'Confirmar o Pix',
		event: 'checkout.session.async_payment_succeeded',
		from: 'processing',
		run: pay,
	},
	pix_failed: {
		label: 'Recusar o Pix',
		event: 'checkout.session.async_payment_failed',
		from: 'processing',
		run: ({ intent }) => {
			intent.status = 'requires_payment_method'
		},
	},
	dispute: {
		label: 'Contestar no banco',
		event: 'charge.dispute.created',
		from: 'paid',
		run: (payment) => {
			payment.charge.disputed = true
			payment.dispute = {
				id: newId('dp'),
				object: 'dispute',
				created: now(),
				payment_intent: payment.intent.id,
				metadata: {},
				status: 'needs_response',
			}
		},
	},
	refund_failed: {
		label: 'Devolver o último reembolso',
		event: 'refund.failed',
		from: 'paid',
		when: ({ refunds }) => refunds.some(isValid),
		run: ({ refunds }) => {
			refunds.findLast(isValid).status = 'failed'
		},
	},
	dispute_won: {
		label: 'Contestação ganha',
		event: 'charge.dispute.closed',
		from: 'disputed',
		run: closeDispute('won'),
	},
	dispute_lost: {
		label: 'Contestação perdida',
		event: 'charge.dispute.closed',
		from: 'disputed',
		run: closeDispute('lost'),
	},
}

function pay(payment) {
	const { session, intent } = payment
	session.status = 'complete'
	session.payment_status = 'paid'
	intent.status = 'succeeded'
	payment.charge = {
		id: newId('ch'),
		object: 'charge',
		amount: session.amount_total,
		amount_refunded: 0,
		disputed: false,
		payment_intent: intent.id,
		metadata: intent.metadata,
	}
}

function closeDispute(status) {
	return ({ dispute }) => {
		dispute.status = status
	}
}

function stateOf({ session, intent, dispute }) {
	if (session.status === 'open') return session.expires_at <= now() ? 'expired' : 'open'
	if (dispute) return dispute.status === 'needs_response' ? 'disputed' : 'closed'
	return intent.status === 'succeeded' ? 'paid' : intent.status
}

const canRun = (action, payment) => action.from === stateOf(payment) && (action.when?.(payment) ?? true)

function createFakeStripe({ escapeHtml, page, isLocalUrl }) {
	const payments = new Map()
	/** Mesma chave de idempotência, mesma resposta. */
	const answers = new Map()
	const subscriptions = createFakeSubscriptions({ escapeHtml, page, newId, now, deliver, StripeRefusal })

	const find = (id) => {
		const payment = payments.get(id)
		if (!payment) throw new StripeRefusal(`No such payment: ${id}`, 'resource_missing')
		return payment
	}
	const byIntent = (id) => [...payments.values()].find(({ intent }) => intent.id === id)

	const sessionView = ({ session, intent, charge }) => ({
		...session,
		status: session.status === 'open' && session.expires_at <= now() ? 'expired' : session.status,
		// Como a Stripe: o pagamento só aparece na sessão depois que a pessoa paga.
		payment_intent: session.status === 'complete' ? { ...intent, latest_charge: charge ?? null } : null,
	})

	function createSession(form, origin) {
		const id = newId('cs_test')
		const { unit_amount: amount, currency, product_data: product } = form.line_items[0].price_data
		payments.set(id, {
			productName: product.name,
			successUrl: form.success_url,
			cancelUrl: form.cancel_url,
			refunds: [],
			session: {
				id,
				object: 'checkout.session',
				status: 'open',
				payment_status: 'unpaid',
				amount_total: Number(amount),
				currency,
				metadata: form.metadata ?? {},
				expires_at: Number(form.expires_at),
				url: `${origin}/stripe/pay/${id}`,
			},
			intent: {
				id: newId('pi'),
				object: 'payment_intent',
				status: 'requires_payment_method',
				metadata: form.payment_intent_data?.metadata ?? {},
			},
		})
		return sessionView(payments.get(id))
	}

	function createRefund(form) {
		const payment = byIntent(form.payment_intent)
		const amount = Number(form.amount)
		const refunded = payment?.refunds.filter(isValid).reduce((total, refund) => total + refund.amount, 0)
		if (!payment?.charge || refunded + amount > payment.charge.amount) {
			throw new StripeRefusal('Refund amount is greater than unrefunded amount on charge')
		}
		if (payment.dispute && payment.dispute.status !== 'won')
			throw new StripeRefusal('This charge has been charged back')
		payment.charge.amount_refunded += amount
		// Como a Stripe, o aviso sai depois e não muda a resposta do reembolso.
		void deliver(payment.successUrl, 'charge.refunded', payment.charge).catch((error) =>
			console.error(error.message)
		)
		const refund = {
			id: newId('re'),
			object: 'refund',
			amount,
			metadata: {},
			status: 'succeeded',
			payment_intent: payment.intent.id,
		}
		payment.refunds.push(refund)
		return { ...refund }
	}

	async function deliver(appUrl, type, object) {
		const target = new URL(WEBHOOK_PATH, appUrl)
		if (!isLocalUrl(target.href)) return
		const body = JSON.stringify({ id: newId('evt'), object: 'event', type, created: now(), data: { object } })
		const timestamp = now()
		const signature = createHmac('sha256', FAKE_STRIPE_WEBHOOK_SECRET).update(`${timestamp}.${body}`).digest('hex')
		const response = await fetch(target, {
			method: 'POST',
			headers: { 'content-type': 'application/json', 'stripe-signature': `t=${timestamp},v1=${signature}` },
			body,
		})
		if (!response.ok) throw new Error(`O app respondeu ${response.status} ao webhook`)
	}

	const buttons = (id, payment) =>
		Object.entries(ACTIONS)
			.filter(([, action]) => canRun(action, payment))
			.map(([name, { label }]) => `<button name="action" value="${name}">${label}</button>`)
			.join(' ')

	const form = (id, payment) => `<form method="post" action="/stripe/pay/${id}">${buttons(id, payment)}</form>`

	const summary = ({ productName, session }) =>
		`${escapeHtml(productName)}: ${(session.amount_total / 100).toFixed(2)} ${escapeHtml(session.currency.toUpperCase())}`

	function payPage(id) {
		const payment = find(id)
		return page(
			'Stripe simulada',
			`<p>${summary(payment)}</p>${form(id, payment) || ''}<p><a href="${escapeHtml(payment.cancelUrl)}">Voltar sem pagar</a></p>`
		)
	}

	function dashboard() {
		const items = [...payments]
			.reverse()
			.map(
				([id, payment]) =>
					`<article><p>${summary(payment)}</p><small>${stateOf(payment)}</small>${form(id, payment)}</article>`
			)
		return page(
			'Pagamentos da demo',
			subscriptions.dashboard() + items.join('') || '<p>Nenhum pagamento ainda.</p>'
		)
	}

	/** `webhook=off` simula o aviso que nunca chegou. */
	async function act(id, params) {
		const payment = find(id)
		const action = Object.hasOwn(ACTIONS, params.action ?? '') ? ACTIONS[params.action] : null
		if (!action || !canRun(action, payment)) throw new StripeRefusal('Ação inválida para este pagamento')
		action.run(payment)
		if (params.webhook !== 'off') {
			const object =
				params.action === 'refund_failed'
					? payment.refunds.findLast(({ status }) => status === 'failed')
					: action.event.startsWith('charge.dispute')
						? payment.dispute
						: sessionView(payment)
			await deliver(payment.successUrl, action.event, object)
		}
		return action.from === 'open' ? payment.successUrl : '/stripe'
	}

	function api(method, { pathname: path, searchParams, origin }, body, headers) {
		const key = headers['idempotency-key']
		if (key && answers.has(key)) return answers.get(key)
		const [resource, id] = path.replace('/v1/', '').replace('checkout/sessions', 'sessions').split('/')
		const run = {
			'POST sessions': () => createSession(parseForm(body), origin),
			'GET sessions': () => sessionView(find(id)),
			'POST refunds': () => createRefund(parseForm(body)),
			'GET payment_intents': () => byIntent(id)?.intent,
		}[`${method} ${resource}`]
		const answer = subscriptions.api(method, path, parseForm(body), searchParams, origin) ?? run?.()
		if (!answer) throw new StripeRefusal(`Unrecognized request URL (${method} ${path})`)
		if (key) answers.set(key, answer)
		return answer
	}

	/** Devolve `{ status, body, headers? }`, ou `null` quando o endereço não é da Stripe. */
	return async function handle(request, url, body) {
		const { method } = request
		const { pathname } = url
		try {
			if (method === 'GET' && (pathname === '/v1/disputes' || pathname === '/v1/refunds')) {
				const payment = byIntent(url.searchParams.get('payment_intent'))
				const data = pathname === '/v1/refunds' ? payment?.refunds : payment?.dispute && [payment.dispute]
				return { status: 200, body: { object: 'list', data: data ?? [], has_more: false } }
			}
			if (pathname.startsWith('/v1/')) {
				return { status: 200, body: api(method, url, body, request.headers) }
			}
			if (pathname === '/stripe') return { status: 200, body: dashboard() }
			const visited = await subscriptions.visit(pathname, method === 'POST' ? parseForm(body) : null)
			if (visited) return visited
			const id = /^\/stripe\/pay\/(\w+)$/.exec(pathname)?.[1]
			if (!id) return null
			if (method !== 'POST') return { status: 200, body: payPage(id) }
			return { status: 303, body: '', headers: { location: await act(id, parseForm(body)) } }
		} catch (error) {
			if (!(error instanceof StripeRefusal)) throw error
			const { message, code } = error
			return {
				status: code === 'resource_missing' ? 404 : 400,
				body: { error: { type: 'invalid_request_error', message, code } },
			}
		}
	}
}

module.exports = { createFakeStripe, FAKE_STRIPE_WEBHOOK_SECRET }
