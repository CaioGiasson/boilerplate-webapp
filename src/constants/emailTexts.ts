import { EMAIL_BRAND } from '@/constants/emailBrand'
import type { ModeratedContentType } from '@/constants/moderation'
import type { AppLocale } from '@/constants/texts'

const app = EMAIL_BRAND.name

type ChallengeTexts = { subject: string; title: string; intro: string; action: string; note: string }

/** Um texto por tipo de conteúdo. O título e o corpo também vão para o sino. */
type ModerationTexts = {
	subject: string
	title: Record<ModeratedContentType, string>
	body: Record<ModeratedContentType, string>
	reason: string
}

export type PurchaseDetails = { product: string; amount: string }

/** O título e o corpo também vão para o sino. */
type PurchaseTexts = { subject: string; title: string; body: (details: PurchaseDetails) => string; action: string }

/** Textos dos e-mails. Ficam fora do catálogo da interface, que vai inteiro para o navegador. */
export type EmailTexts = {
	footer: string
	linkFallback: string
	codeHint: string
	verify: ChallengeTexts
	changeOld: ChallengeTexts
	changeNew: ChallengeTexts
	passwordReset: ChallengeTexts
	accountVerified: { subject: string; title: string; body: string; note: string }
	newLogin: { subject: string; title: string; body: string; action: string; note: string }
	googleLinked: { subject: string; title: string; body: string; action: string; note: string }
	googleUnlinked: { subject: string; title: string; body: string; action: string; note: string }
	moderationRemoved: ModerationTexts & { howToAppeal: string; action: string }
	moderationRestored: ModerationTexts
	moderationUpheld: ModerationTexts
	subscriptionStarted: PurchaseTexts
	subscriptionPaymentFailed: PurchaseTexts
	subscriptionEnded: PurchaseTexts
	purchasePaid: PurchaseTexts
	purchaseFailed: PurchaseTexts
	purchaseRefunded: PurchaseTexts
	refundFailed: PurchaseTexts
	disputeOpened: PurchaseTexts
	disputeClosed: PurchaseTexts
	deletionRequested: {
		subject: string
		title: string
		requestedAt: (date: string) => string
		quarantine: string
		deadline: (date: string) => string
		howToCancel: string
		signIn: string
		details: string
		irreversible: string
		note: string
	}
	deletionCancelled: {
		subject: string
		title: string
		cancelledAt: (date: string) => string
		restored: string
		signIn: string
		note: string
	}
}

export const EMAIL_TEXTS: Record<AppLocale, EmailTexts> = {
	pt: {
		footer: `E-mail automático sobre a sua conta no ${app}.`,
		linkFallback: 'Se o botão não abrir, copie este endereço no navegador:',
		codeHint: 'O código e o link valem por 1 hora.',
		verify: {
			subject: `Confirme sua conta no ${app}`,
			title: 'Confirme seu e-mail',
			intro: 'Digite este código no seu perfil ou use o botão abaixo.',
			action: 'Confirmar e-mail',
			note: 'Se você não criou esta conta, ignore esta mensagem.',
		},
		changeOld: {
			subject: `Confirme a troca de e-mail da sua conta no ${app}`,
			title: 'Confirme a troca de e-mail',
			intro: 'Pediram a troca do e-mail da sua conta. Para continuar, digite este código no seu perfil ou use o botão abaixo.',
			action: 'Confirmar a troca',
			note: 'Se não foi você, ignore esta mensagem e troque sua senha.',
		},
		changeNew: {
			subject: `Confirme seu novo e-mail no ${app}`,
			title: 'Confirme seu novo e-mail',
			intro: 'Para passar a usar este endereço, digite este código no seu perfil ou use o botão abaixo.',
			action: 'Confirmar novo e-mail',
			note: 'Se você não pediu esta troca, ignore esta mensagem.',
		},
		passwordReset: {
			subject: `Redefina sua senha do ${app}`,
			title: 'Redefina sua senha',
			intro: 'Digite este código na tela de redefinição ou use o botão abaixo.',
			action: 'Redefinir senha',
			note: 'Se você não pediu para trocar a senha, ignore esta mensagem.',
		},
		accountVerified: {
			subject: `Sua conta no ${app} foi confirmada`,
			title: 'E-mail confirmado',
			body: 'Agora você pode trocar de e-mail e recuperar a conta por este endereço.',
			note: 'Se não foi você que confirmou esta conta, fale com o suporte.',
		},
		newLogin: {
			subject: `Novo acesso à sua conta no ${app}`,
			title: 'Novo acesso à sua conta',
			body: 'Alguém acabou de entrar na sua conta. Se foi você, não precisa fazer nada.',
			action: 'Ver meu perfil',
			note: 'Se não foi você, troque sua senha o quanto antes e encerre as sessões que não reconhecer.',
		},
		googleLinked: {
			subject: `O Google foi vinculado à sua conta no ${app}`,
			title: 'Google vinculado à sua conta',
			body: 'A partir de agora, dá para entrar na sua conta com o Google, usando este e-mail. Se foi você, não precisa fazer nada.',
			action: 'Ver meu perfil',
			note: 'Se não foi você, proteja sua conta do Google, troque a senha daqui e encerre as sessões que não reconhecer.',
		},
		googleUnlinked: {
			subject: `O Google foi desvinculado da sua conta no ${app}`,
			title: 'Google desvinculado da sua conta',
			body: 'O Google não abre mais a sua conta. Para entrar, use a sua senha. Se foi você, não precisa fazer nada.',
			action: 'Ver meu perfil',
			note: 'Se não foi você, troque sua senha o quanto antes e encerre as sessões que não reconhecer.',
		},
		moderationRemoved: {
			subject: `Decisão da moderação sobre a sua conta no ${app}`,
			title: { account: 'Sua conta foi banida' },
			body: { account: 'A administração baniu a sua conta, e você não consegue mais entrar.' },
			reason: 'Motivo:',
			howToAppeal:
				'Se você acha que houve um engano, pode recorrer uma vez. Escreva o que a administração precisa saber.',
			action: 'Ver a decisão e recorrer',
		},
		moderationRestored: {
			subject: `Decisão da moderação revista no ${app}`,
			title: { account: 'Sua conta foi liberada' },
			body: { account: 'A administração reviu a decisão. Você já pode entrar de novo.' },
			reason: 'Motivo:',
		},
		moderationUpheld: {
			subject: `Resposta ao seu recurso no ${app}`,
			title: { account: 'Seu recurso foi negado' },
			body: { account: 'A administração leu o seu recurso e manteve o banimento da conta.' },
			reason: 'Motivo:',
		},
		subscriptionStarted: {
			subject: `Assinatura ativa no ${app}`,
			title: 'Assinatura ativa',
			body: ({ product, amount }) =>
				`Seu plano ${product} está ativo, por ${amount}. Você pode trocar ou cancelar quando quiser.`,
			action: 'Ver minha assinatura',
		},
		subscriptionPaymentFailed: {
			subject: `Não conseguimos cobrar sua assinatura do ${app}`,
			title: 'Pagamento da assinatura recusado',
			body: ({ product }) =>
				`A cobrança do plano ${product} não passou. Você continua com o plano enquanto tentamos de novo. Confira o cartão para não perder o acesso.`,
			action: 'Conferir o pagamento',
		},
		subscriptionEnded: {
			subject: `Sua assinatura do ${app} terminou`,
			title: 'Assinatura encerrada',
			body: ({ product }) =>
				`O plano ${product} terminou. Seus arquivos continuam guardados, e você pode assinar de novo quando quiser.`,
			action: 'Ver os planos',
		},
		purchasePaid: {
			subject: `Pagamento confirmado no ${app}`,
			title: 'Pagamento confirmado',
			body: ({ product, amount }) => `Recebemos ${amount} por ${product}. Já está na sua conta.`,
			action: 'Ver minhas compras',
		},
		purchaseFailed: {
			subject: `Pagamento não confirmado no ${app}`,
			title: 'Pagamento não confirmado',
			body: ({ product, amount }) =>
				`O pagamento de ${amount} por ${product} não foi confirmado, e nada foi entregue. Você pode tentar de novo.`,
			action: 'Ir para a loja',
		},
		purchaseRefunded: {
			subject: `Reembolso no ${app}`,
			title: 'Reembolso feito',
			body: ({ product, amount }) =>
				`Total devolvido até agora por ${product}: ${amount}. O prazo para o dinheiro aparecer depende do seu banco.`,
			action: 'Ver minhas compras',
		},
		refundFailed: {
			subject: `Reembolso não concluído no ${app}`,
			title: 'Reembolso não concluído',
			body: ({ product, amount }) =>
				`O banco devolveu um reembolso de ${amount} de ${product}. O dinheiro voltou para a sua conta da Stripe e o produto foi entregue de novo. Combine com a pessoa outra forma de devolver.`,
			action: 'Ver as compras',
		},
		disputeOpened: {
			subject: `Compra contestada no ${app}`,
			title: 'Compra contestada',
			body: ({ product, amount }) =>
				`Quem comprou ${product}, por ${amount}, contestou o pagamento no banco. Responda pelo painel da Stripe dentro do prazo indicado lá.`,
			action: 'Ver as compras',
		},
		disputeClosed: {
			subject: `Contestação encerrada no ${app}`,
			title: 'Contestação encerrada',
			body: ({ product, amount }) =>
				`A contestação da compra de ${product}, por ${amount}, terminou. O resultado está na lista de compras.`,
			action: 'Ver as compras',
		},
		deletionRequested: {
			subject: `Pedido de exclusão da sua conta no ${app}: 30 dias para desistir`,
			title: 'Recebemos o pedido de exclusão da sua conta',
			requestedAt: (date) => `Pedido feito em ${date} (UTC).`,
			quarantine:
				'Sua conta e seus conteúdos ficam ocultos e podem ser recuperados por 30 dias, se você entrar e cancelar a exclusão.',
			deadline: (date) => `Prazo para cancelar: ${date} (UTC).`,
			howToCancel: 'Para cancelar, entre de novo. Você verá as opções CANCELAR e MANTER a exclusão do perfil.',
			signIn: 'Entrar e cancelar a exclusão',
			details: 'Detalhes da exclusão',
			irreversible:
				'Conforme a LGPD, depois desse prazo os dados são excluídos de forma IRRECUPERÁVEL: a conta é anonimizada, e os arquivos e conteúdos saem do ambiente online.',
			note: 'Se você não pediu esta exclusão, entre agora, cancele o pedido e troque sua senha.',
		},
		deletionCancelled: {
			subject: `Exclusão da sua conta no ${app} cancelada`,
			title: 'A exclusão da sua conta foi cancelada',
			cancelledAt: (date) => `Cancelamento feito por você em ${date} (UTC).`,
			restored: 'Sua conta e seus conteúdos voltaram a ficar disponíveis.',
			signIn: 'Entrar',
			note: 'Se não foi você que cancelou, troque sua senha agora e revise a segurança da conta.',
		},
	},
	en: {
		footer: `Automatic email about your ${app} account.`,
		linkFallback: 'If the button does not open, copy this address into your browser:',
		codeHint: 'The code and the link are valid for 1 hour.',
		verify: {
			subject: `Confirm your ${app} account`,
			title: 'Confirm your email',
			intro: 'Enter this code in your profile, or use the button below.',
			action: 'Confirm email',
			note: 'If you did not create this account, ignore this message.',
		},
		changeOld: {
			subject: `Confirm the email change on your ${app} account`,
			title: 'Confirm the email change',
			intro: 'Someone asked to change the email on your account. To continue, enter this code in your profile, or use the button below.',
			action: 'Confirm the change',
			note: 'If this was not you, ignore this message and change your password.',
		},
		changeNew: {
			subject: `Confirm your new ${app} email`,
			title: 'Confirm your new email',
			intro: 'To start using this address, enter this code in your profile, or use the button below.',
			action: 'Confirm new email',
			note: 'If you did not ask for this change, ignore this message.',
		},
		passwordReset: {
			subject: `Reset your ${app} password`,
			title: 'Reset your password',
			intro: 'Enter this code on the reset page, or use the button below.',
			action: 'Reset password',
			note: 'If you did not ask to change your password, ignore this message.',
		},
		accountVerified: {
			subject: `Your ${app} account is confirmed`,
			title: 'Email confirmed',
			body: 'You can now change your email and recover your account with this address.',
			note: 'If you did not confirm this account, contact support.',
		},
		newLogin: {
			subject: `New login to your ${app} account`,
			title: 'New login to your account',
			body: 'Someone just signed in to your account. If this was you, no action is needed.',
			action: 'View my profile',
			note: 'If this was not you, change your password as soon as possible and end any session you do not recognize.',
		},
		googleLinked: {
			subject: `Google was linked to your ${app} account`,
			title: 'Google linked to your account',
			body: 'From now on, you can sign in to your account with Google, using this email address. If this was you, no action is needed.',
			action: 'View my profile',
			note: 'If this was not you, secure your Google account, change your password here and end any session you do not recognize.',
		},
		googleUnlinked: {
			subject: `Google was unlinked from your ${app} account`,
			title: 'Google unlinked from your account',
			body: 'Google can no longer open your account. To sign in, use your password. If this was you, no action is needed.',
			action: 'View my profile',
			note: 'If this was not you, change your password as soon as possible and end any session you do not recognize.',
		},
		moderationRemoved: {
			subject: `Moderation decision about your ${app} account`,
			title: { account: 'Your account was banned' },
			body: { account: 'The administrators banned your account, and you can no longer sign in.' },
			reason: 'Reason:',
			howToAppeal:
				'If you think this is a mistake, you can appeal once. Write what the administrators need to know.',
			action: 'See the decision and appeal',
		},
		moderationRestored: {
			subject: `Moderation decision reviewed on ${app}`,
			title: { account: 'Your account was reinstated' },
			body: { account: 'The administrators reviewed the decision. You can sign in again.' },
			reason: 'Reason:',
		},
		moderationUpheld: {
			subject: `Answer to your appeal on ${app}`,
			title: { account: 'Your appeal was denied' },
			body: { account: 'The administrators read your appeal and kept the account ban.' },
			reason: 'Reason:',
		},
		subscriptionStarted: {
			subject: `Your ${app} subscription is active`,
			title: 'Subscription active',
			body: ({ product, amount }) =>
				`Your ${product} plan is active, for ${amount}. You can switch or cancel whenever you want.`,
			action: 'See my subscription',
		},
		subscriptionPaymentFailed: {
			subject: `We could not charge your ${app} subscription`,
			title: 'Subscription payment declined',
			body: ({ product }) =>
				`The charge for the ${product} plan did not go through. You keep the plan while we try again. Check your card so you do not lose access.`,
			action: 'Check the payment',
		},
		subscriptionEnded: {
			subject: `Your ${app} subscription ended`,
			title: 'Subscription ended',
			body: ({ product }) =>
				`The ${product} plan ended. Your files are still stored, and you can subscribe again whenever you want.`,
			action: 'See the plans',
		},
		purchasePaid: {
			subject: `Payment confirmed on ${app}`,
			title: 'Payment confirmed',
			body: ({ product, amount }) => `We received ${amount} for ${product}. It is already in your account.`,
			action: 'See my purchases',
		},
		purchaseFailed: {
			subject: `Payment not confirmed on ${app}`,
			title: 'Payment not confirmed',
			body: ({ product, amount }) =>
				`The payment of ${amount} for ${product} was not confirmed, and nothing was delivered. You can try again.`,
			action: 'Go to the store',
		},
		purchaseRefunded: {
			subject: `Refund on ${app}`,
			title: 'Refund issued',
			body: ({ product, amount }) =>
				`Total refunded so far for ${product}: ${amount}. When the money shows up depends on your bank.`,
			action: 'See my purchases',
		},
		refundFailed: {
			subject: `Refund not completed on ${app}`,
			title: 'Refund not completed',
			body: ({ product, amount }) =>
				`The bank returned a refund of ${amount} for ${product}. The money is back in your Stripe account and the product was delivered again. Arrange another way to pay the buyer back.`,
			action: 'See the purchases',
		},
		disputeOpened: {
			subject: `Disputed purchase on ${app}`,
			title: 'Disputed purchase',
			body: ({ product, amount }) =>
				`The buyer of ${product}, for ${amount}, disputed the payment with their bank. Respond in the Stripe dashboard before the deadline shown there.`,
			action: 'See the purchases',
		},
		disputeClosed: {
			subject: `Dispute closed on ${app}`,
			title: 'Dispute closed',
			body: ({ product, amount }) =>
				`The dispute over the purchase of ${product}, for ${amount}, is over. The outcome is in the purchase list.`,
			action: 'See the purchases',
		},
		deletionRequested: {
			subject: `Request to delete your ${app} account: 30 days to change your mind`,
			title: 'We received the request to delete your account',
			requestedAt: (date) => `Request made on ${date} (UTC).`,
			quarantine:
				'Your account and content stay hidden and can be recovered for 30 days, if you sign in and cancel the deletion.',
			deadline: (date) => `Deadline to cancel: ${date} (UTC).`,
			howToCancel: 'To cancel, sign in again. You will see the options to CANCEL or KEEP the profile deletion.',
			signIn: 'Sign in and cancel the deletion',
			details: 'Deletion details',
			irreversible:
				'Under the LGPD (Brazilian data protection law), after that deadline your data is deleted IRREVERSIBLY: the account is anonymized, and files and content leave the online environment.',
			note: 'If you did not ask for this deletion, sign in now, cancel the request and change your password.',
		},
		deletionCancelled: {
			subject: `Deletion of your ${app} account cancelled`,
			title: 'The deletion of your account was cancelled',
			cancelledAt: (date) => `Cancelled by you on ${date} (UTC).`,
			restored: 'Your account and content are available again.',
			signIn: 'Sign in',
			note: 'If you did not cancel it, change your password now and review your account security.',
		},
	},
	es: {
		footer: `Correo automático sobre tu cuenta en ${app}.`,
		linkFallback: 'Si el botón no se abre, copia esta dirección en el navegador:',
		codeHint: 'El código y el enlace valen por 1 hora.',
		verify: {
			subject: `Confirma tu cuenta en ${app}`,
			title: 'Confirma tu correo',
			intro: 'Escribe este código en tu perfil o usa el botón de abajo.',
			action: 'Confirmar correo',
			note: 'Si no creaste esta cuenta, ignora este mensaje.',
		},
		changeOld: {
			subject: `Confirma el cambio de correo de tu cuenta en ${app}`,
			title: 'Confirma el cambio de correo',
			intro: 'Pidieron cambiar el correo de tu cuenta. Para continuar, escribe este código en tu perfil o usa el botón de abajo.',
			action: 'Confirmar el cambio',
			note: 'Si no fuiste tú, ignora este mensaje y cambia tu contraseña.',
		},
		changeNew: {
			subject: `Confirma tu nuevo correo en ${app}`,
			title: 'Confirma tu nuevo correo',
			intro: 'Para empezar a usar esta dirección, escribe este código en tu perfil o usa el botón de abajo.',
			action: 'Confirmar nuevo correo',
			note: 'Si no pediste este cambio, ignora este mensaje.',
		},
		passwordReset: {
			subject: `Restablece tu contraseña de ${app}`,
			title: 'Restablece tu contraseña',
			intro: 'Escribe este código en la pantalla de restablecimiento o usa el botón de abajo.',
			action: 'Restablecer contraseña',
			note: 'Si no pediste cambiar la contraseña, ignora este mensaje.',
		},
		accountVerified: {
			subject: `Tu cuenta en ${app} fue confirmada`,
			title: 'Correo confirmado',
			body: 'Ahora puedes cambiar de correo y recuperar la cuenta con esta dirección.',
			note: 'Si no confirmaste esta cuenta, contacta con soporte.',
		},
		newLogin: {
			subject: `Nuevo acceso a tu cuenta en ${app}`,
			title: 'Nuevo acceso a tu cuenta',
			body: 'Alguien acaba de entrar en tu cuenta. Si fuiste tú, no tienes que hacer nada.',
			action: 'Ver mi perfil',
			note: 'Si no fuiste tú, cambia tu contraseña cuanto antes y cierra las sesiones que no reconozcas.',
		},
		googleLinked: {
			subject: `Google se vinculó a tu cuenta en ${app}`,
			title: 'Google vinculado a tu cuenta',
			body: 'A partir de ahora puedes entrar en tu cuenta con Google, usando este correo. Si fuiste tú, no tienes que hacer nada.',
			action: 'Ver mi perfil',
			note: 'Si no fuiste tú, protege tu cuenta de Google, cambia la contraseña de aquí y cierra las sesiones que no reconozcas.',
		},
		googleUnlinked: {
			subject: `Google se desvinculó de tu cuenta en ${app}`,
			title: 'Google desvinculado de tu cuenta',
			body: 'Google ya no abre tu cuenta. Para entrar, usa tu contraseña. Si fuiste tú, no tienes que hacer nada.',
			action: 'Ver mi perfil',
			note: 'Si no fuiste tú, cambia tu contraseña cuanto antes y cierra las sesiones que no reconozcas.',
		},
		moderationRemoved: {
			subject: `Decisión de moderación sobre tu cuenta en ${app}`,
			title: { account: 'Tu cuenta fue suspendida' },
			body: { account: 'La administración suspendió tu cuenta y ya no puedes entrar.' },
			reason: 'Motivo:',
			howToAppeal:
				'Si crees que es un error, puedes apelar una vez. Escribe lo que la administración necesita saber.',
			action: 'Ver la decisión y apelar',
		},
		moderationRestored: {
			subject: `Decisión de moderación revisada en ${app}`,
			title: { account: 'Tu cuenta fue restablecida' },
			body: { account: 'La administración revisó la decisión. Ya puedes entrar de nuevo.' },
			reason: 'Motivo:',
		},
		moderationUpheld: {
			subject: `Respuesta a tu apelación en ${app}`,
			title: { account: 'Tu apelación fue rechazada' },
			body: { account: 'La administración leyó tu apelación y mantuvo la suspensión de la cuenta.' },
			reason: 'Motivo:',
		},
		subscriptionStarted: {
			subject: `Tu suscripción a ${app} está activa`,
			title: 'Suscripción activa',
			body: ({ product, amount }) =>
				`Tu plan ${product} está activo, por ${amount}. Puedes cambiarlo o cancelarlo cuando quieras.`,
			action: 'Ver mi suscripción',
		},
		subscriptionPaymentFailed: {
			subject: `No pudimos cobrar tu suscripción a ${app}`,
			title: 'Pago de la suscripción rechazado',
			body: ({ product }) =>
				`El cobro del plan ${product} no pasó. Conservas el plan mientras lo intentamos de nuevo. Revisa la tarjeta para no perder el acceso.`,
			action: 'Revisar el pago',
		},
		subscriptionEnded: {
			subject: `Tu suscripción a ${app} terminó`,
			title: 'Suscripción terminada',
			body: ({ product }) =>
				`El plan ${product} terminó. Tus archivos siguen guardados y puedes suscribirte de nuevo cuando quieras.`,
			action: 'Ver los planes',
		},
		purchasePaid: {
			subject: `Pago confirmado en ${app}`,
			title: 'Pago confirmado',
			body: ({ product, amount }) => `Recibimos ${amount} por ${product}. Ya está en tu cuenta.`,
			action: 'Ver mis compras',
		},
		purchaseFailed: {
			subject: `Pago no confirmado en ${app}`,
			title: 'Pago no confirmado',
			body: ({ product, amount }) =>
				`El pago de ${amount} por ${product} no se confirmó y no se entregó nada. Puedes intentarlo de nuevo.`,
			action: 'Ir a la tienda',
		},
		purchaseRefunded: {
			subject: `Reembolso en ${app}`,
			title: 'Reembolso realizado',
			body: ({ product, amount }) =>
				`Total devuelto hasta ahora por ${product}: ${amount}. El plazo para ver el dinero depende de tu banco.`,
			action: 'Ver mis compras',
		},
		refundFailed: {
			subject: `Reembolso no completado en ${app}`,
			title: 'Reembolso no completado',
			body: ({ product, amount }) =>
				`El banco rechazó un reembolso de ${amount} de ${product}. El dinero volvió a tu cuenta de Stripe y el producto se entregó de nuevo. Acuerda con la persona otra forma de devolverlo.`,
			action: 'Ver las compras',
		},
		disputeOpened: {
			subject: `Compra disputada en ${app}`,
			title: 'Compra disputada',
			body: ({ product, amount }) =>
				`Quien compró ${product}, por ${amount}, disputó el pago en su banco. Responde en el panel de Stripe antes del plazo indicado allí.`,
			action: 'Ver las compras',
		},
		disputeClosed: {
			subject: `Disputa cerrada en ${app}`,
			title: 'Disputa cerrada',
			body: ({ product, amount }) =>
				`La disputa por la compra de ${product}, por ${amount}, terminó. El resultado está en la lista de compras.`,
			action: 'Ver las compras',
		},
		deletionRequested: {
			subject: `Solicitud de eliminación de tu cuenta en ${app}: 30 días para cancelarla`,
			title: 'Recibimos la solicitud de eliminación de tu cuenta',
			requestedAt: (date) => `Solicitud realizada el ${date} (UTC).`,
			quarantine:
				'Tu cuenta y tus contenidos quedan ocultos y puedes recuperarlos durante 30 días, si inicias sesión y cancelas la eliminación.',
			deadline: (date) => `Plazo para cancelar: ${date} (UTC).`,
			howToCancel:
				'Para cancelar, inicia sesión de nuevo. Verás las opciones CANCELAR y MANTENER la eliminación del perfil.',
			signIn: 'Iniciar sesión y cancelar la eliminación',
			details: 'Detalles de la eliminación',
			irreversible:
				'Conforme a la LGPD (ley brasileña de protección de datos), después de ese plazo los datos se eliminan de forma IRRECUPERABLE: la cuenta se anonimiza, y los archivos y contenidos salen del entorno online.',
			note: 'Si no pediste esta eliminación, inicia sesión ahora, cancela la solicitud y cambia tu contraseña.',
		},
		deletionCancelled: {
			subject: `Eliminación de tu cuenta en ${app} cancelada`,
			title: 'La eliminación de tu cuenta fue cancelada',
			cancelledAt: (date) => `Cancelada por ti el ${date} (UTC).`,
			restored: 'Tu cuenta y tus contenidos vuelven a estar disponibles.',
			signIn: 'Iniciar sesión',
			note: 'Si no la cancelaste, cambia tu contraseña ahora y revisa la seguridad de la cuenta.',
		},
	},
}
