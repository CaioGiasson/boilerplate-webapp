/**
 * Assinaturas da Stripe simulada: só o que `src/services/Billing/StripeSubscriptions.service.ts` usa, com página de
 * assinar e portal do cliente. Trocar para um plano mais barato espera o fim do período, como no portal de verdade; não
 * há cobrança proporcional.
 */
const DAY = 24 * 60 * 60
const PERIOD_DAYS = { month: 30, year: 365 }

const listOf = (data) => ({ object: 'list', data, has_more: false })

/** O que cada botão do portal faz com a assinatura. */
const ACTIONS = {
	cancel: {
		label: 'Cancelar no fim do período',
		when: ({ cancel_at_period_end: ending }) => !ending,
		run: (subscription) => setEnding(subscription, true),
	},
	resume: {
		label: 'Desfazer o cancelamento',
		when: ({ cancel_at_period_end: ending }) => ending,
		run: (subscription) => setEnding(subscription, false),
	},
	fail_payment: {
		label: 'Recusar a próxima cobrança',
		when: ({ status }) => status === 'active',
		run: (subscription) => {
			subscription.status = 'past_due'
		},
	},
	settle: {
		label: 'Pagar a cobrança atrasada',
		when: ({ status }) => status === 'past_due' || status === 'unpaid',
		run: (subscription) => {
			subscription.status = 'active'
		},
	},
	suspend: {
		label: 'Desistir de cobrar',
		when: ({ status }) => status === 'past_due',
		run: (subscription) => {
			subscription.status = 'unpaid'
		},
	},
	renew: {
		label: 'Virar o período',
		when: ({ status, cancel_at_period_end: ending }) => status === 'active' && !ending,
		run: (subscription) => {
			subscription.items = subscription.next ?? subscription.items
			clearSchedule(subscription)
		},
	},
	end: {
		label: 'Encerrar agora',
		when: () => true,
		run: (subscription) => {
			subscription.status = 'canceled'
		},
	},
}

function clearSchedule(subscription) {
	subscription.schedule = null
	subscription.next = undefined
}

function setEnding(subscription, ending) {
	subscription.cancel_at_period_end = ending
	subscription.cancel_at = ending ? subscription.items.data[0].current_period_end : null
}

function createFakeSubscriptions({ escapeHtml, page, newId, now, deliver, StripeRefusal }) {
	const customers = new Map()
	const products = new Map()
	const prices = new Map()
	const sessions = new Map()
	const configurations = new Map()

	const get = (map, id) => {
		const found = map.get(id)
		if (!found) throw new StripeRefusal(`No such object: ${id}`, 'resource_missing')
		return found
	}
	const add = (map, value) => {
		map.set(value.id, value)
		return value
	}
	const customerOf = (id) => {
		const customer = get(customers, id)
		if (customer.deleted) throw new StripeRefusal(`No such customer: ${id}`, 'resource_missing')
		return customer
	}
	const findSubscription = (matches) => {
		const found = [...customers.values()].flatMap((item) => item.subscriptions).find(matches)
		if (!found) throw new StripeRefusal('No such subscription', 'resource_missing')
		return found
	}
	const subscriptionsOf = (id) => customerOf(id).subscriptions
	const isOpen = ({ status }) => status !== 'canceled'
	const current = (id) => subscriptionsOf(id).find(isOpen)
	const isUsable = ({ status, expires_at: expiresAt }) => status === 'open' && expiresAt > now()

	const itemFor = (price) => ({
		id: newId('si'),
		price,
		current_period_end: now() + PERIOD_DAYS[price.recurring.interval] * DAY,
	})

	const routes = {
		'POST customers': ({ form }) => {
			const customer = add(customers, { id: newId('cus'), object: 'customer', email: form.email })
			// Fora da resposta: a Stripe não devolve as assinaturas junto.
			Object.defineProperty(customer, 'subscriptions', { value: [] })
			return customer
		},
		'GET customers': ({ id }) => get(customers, id),
		'DELETE customers': ({ id }) => {
			const customer = customerOf(id)
			for (const subscription of customer.subscriptions) subscription.status = 'canceled'
			customer.deleted = true
			return customer
		},
		'POST products': ({ form }) => {
			if (products.has(form.id)) throw new StripeRefusal('Product already exists.', 'resource_already_exists')
			return add(products, { id: form.id, object: 'product', name: form.name })
		},
		'GET prices': ({ query }) =>
			listOf([...prices.values()].filter((price) => price.lookup_key === query.get('lookup_keys[0]'))),
		'POST prices': ({ form }) =>
			add(prices, {
				id: newId('price'),
				object: 'price',
				product: get(products, form.product).id,
				currency: form.currency,
				unit_amount: Number(form.unit_amount),
				recurring: { interval: form.recurring.interval },
				lookup_key: form.lookup_key,
			}),
		'GET checkout/sessions': ({ query }) => {
			const id = customerOf(query.get('customer')).id
			return listOf([...sessions.values()].filter((session) => session.customer === id && isUsable(session)))
		},
		'POST checkout/sessions': ({ form, origin }) => {
			const id = newId('cs_test')
			return add(sessions, {
				id,
				object: 'checkout.session',
				mode: 'subscription',
				status: 'open',
				customer: customerOf(form.customer).id,
				price: get(prices, form.line_items[0].price).id,
				success_url: form.success_url,
				cancel_url: form.cancel_url,
				expires_at: Number(form.expires_at),
				url: `${origin}/stripe/subscribe/${id}`,
			})
		},
		'POST checkout/sessions/expire': ({ id }) => {
			const session = get(sessions, id)
			session.status = 'expired'
			return session
		},
		'GET subscriptions': ({ query }) => listOf([...subscriptionsOf(query.get('customer'))].reverse()),
		'POST subscriptions': ({ id, form }) => {
			const subscription = findSubscription((item) => item.id === id)
			if (subscription.schedule) throw new StripeRefusal('The subscription is managed by a subscription schedule')
			setEnding(subscription, form.cancel_at_period_end === 'true')
			return subscription
		},
		'DELETE subscriptions': ({ id }) => {
			const subscription = findSubscription((item) => item.id === id)
			subscription.status = 'canceled'
			return subscription
		},
		'POST subscription_schedules/release': ({ id }) => {
			clearSchedule(findSubscription(({ schedule }) => schedule === id))
			return { id, object: 'subscription_schedule', status: 'released' }
		},
		'GET billing_portal/configurations': () => listOf([...configurations.values()]),
		'POST billing_portal/configurations': ({ id, form }) =>
			add(configurations, { id: id ?? newId('bpc'), metadata: form.metadata }),
		'POST billing_portal/sessions': ({ form, origin }) => {
			get(configurations, form.configuration)
			const customer = customerOf(form.customer)
			Object.defineProperty(customer, 'returnUrl', { value: form.return_url, configurable: true })
			return { id: newId('bps'), url: `${origin}/stripe/portal/${customer.id}` }
		},
	}

	/** `null` quando o pedido não é de assinatura. */
	function api(method, path, form, query, origin) {
		if (path === '/v1/checkout/sessions' && method === 'POST' && form.mode !== 'subscription') return null
		if (path === '/v1/checkout/sessions' && method === 'GET' && !query.has('customer')) return null
		const [, resource, id, action] =
			/^\/v1\/((?:checkout|billing_portal)\/\w+|\w+)(?:\/(\w+))?(?:\/(\w+))?$/.exec(path) ?? []
		const route = `${method} ${resource}${action ? `/${action}` : ''}`
		if (route === 'GET checkout/sessions' && id) return null
		return Object.hasOwn(routes, route) ? routes[route]({ id, form, query, origin }) : null
	}

	const describe = ({ product, unit_amount: amount, currency, recurring }) =>
		`${escapeHtml(products.get(product).name)}: ${(amount / 100).toFixed(2)} ${escapeHtml(currency.toUpperCase())}/${recurring.interval}`

	const button = (action, label) => `<button name="action" value="${escapeHtml(action)}">${label}</button>`

	function subscribePage(session) {
		const pay = isUsable(session) ? `<form method="post">${button('subscribe', 'Assinar com cartão')}</form>` : ''
		return page(
			'Stripe simulada',
			`<p>${describe(get(prices, session.price))}</p>${pay}<p><a href="${escapeHtml(session.cancel_url)}">Voltar sem assinar</a></p>`
		)
	}

	async function subscribe(session, params) {
		if (params.action !== 'subscribe' || !isUsable(session)) throw new StripeRefusal('Página já usada ou vencida')
		session.status = 'complete'
		const subscription = {
			id: newId('sub'),
			object: 'subscription',
			customer: session.customer,
			status: 'active',
			created: now(),
			cancel_at: null,
			cancel_at_period_end: false,
			schedule: null,
			items: listOf([itemFor(get(prices, session.price))]),
		}
		subscriptionsOf(session.customer).push(subscription)
		if (params.webhook !== 'off') await deliver(session.success_url, 'customer.subscription.created', subscription)
		return session.success_url
	}

	function portalPage(customer) {
		const subscription = current(customer.id)
		const back = `<p><a href="${escapeHtml(customer.returnUrl ?? '/stripe')}">Voltar para o app</a></p>`
		if (!subscription) return page('Portal da Stripe simulada', `<p>Nenhuma assinatura.</p>${back}`)
		const { price } = subscription.items.data[0]
		const plans = [...prices.values()].filter(({ id }) => id !== price.id)
		const actions = Object.entries(ACTIONS).filter(([, { when }]) => when(subscription))
		const buttons = [
			...plans.map((plan) => button(plan.id, `Trocar para ${describe(plan)}`)),
			...actions.map(([name, { label }]) => button(name, label)),
		]
		return page(
			'Portal da Stripe simulada',
			`<p>${describe(price)}</p><small>${subscription.status}</small><form method="post">${buttons.join(' ')}</form>${back}`
		)
	}

	function switchTo(subscription, price) {
		const items = listOf([itemFor(price)])
		clearSchedule(subscription)
		if (price.unit_amount >= subscription.items.data[0].price.unit_amount) subscription.items = items
		else Object.assign(subscription, { schedule: newId('sub_sched'), next: items })
	}

	async function change(customer, params) {
		const subscription = current(customer.id)
		const action = Object.hasOwn(ACTIONS, params.action ?? '') ? ACTIONS[params.action] : null
		const price = prices.get(params.action)
		if (!subscription || !(price || action?.when(subscription))) throw new StripeRefusal('Ação inválida')
		if (price) switchTo(subscription, price)
		else action.run(subscription)
		if (params.webhook !== 'off' && customer.returnUrl) {
			const event = isOpen(subscription) ? 'updated' : 'deleted'
			await deliver(customer.returnUrl, `customer.subscription.${event}`, subscription)
		}
		return `/stripe/portal/${customer.id}`
	}

	/** Página da pessoa, ou `null` quando o endereço é de outra coisa. `params` só existe no POST. */
	async function visit(pathname, params) {
		const [, kind, id] = /^\/stripe\/(subscribe|portal)\/(\w+)$/.exec(pathname) ?? []
		if (!kind) return null
		const target = get(kind === 'portal' ? customers : sessions, id)
		if (!params) return { status: 200, body: kind === 'portal' ? portalPage(target) : subscribePage(target) }
		const location = await (kind === 'portal' ? change(target, params) : subscribe(target, params))
		return { status: 303, body: '', headers: { location } }
	}

	const dashboard = () =>
		[...customers.values()]
			.filter(({ id, deleted }) => !deleted && current(id))
			.map(
				({ id, email }) =>
					`<article><p>${describe(current(id).items.data[0].price)}</p><small>${current(id).status}</small> <a href="/stripe/portal/${id}">Portal de ${escapeHtml(email)}</a></article>`
			)
			.join('')

	return { api, visit, dashboard }
}

module.exports = { createFakeSubscriptions }
