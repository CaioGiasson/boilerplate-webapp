import type { AppLocale } from '@/constants/texts'
import UseCaseMasterPort, { Injectables } from '@/masterPorts/UseCase.masterport'
import { UnauthorizedError, ValidationError } from '@/errors'
import UserRepository from '@/repositories/User.repository'
import { isWithinAccountDeletionQuarantine } from '@/constants/accountDeletion'
import { getEmailService } from '@/services/Email/Email.service'
import type { EmailPort } from '@/services/Email/email.port'
import { completeLogin, type CompletedLogin } from '@/useCases/shared/completeLogin'
import { requireTwoFactorKey, consumeLoginSecondFactor, type SecondFactorInput } from '@/useCases/shared/secondFactor'
import { revocationStamp, verifyTwoFactorChallenge } from '@/utils/twoFactorChallenge'

type Input = SecondFactorInput & {
	/** `challengeToken` devolvido por `POST /auth/login` quando a conta tem 2FA. */
	challengeToken: string
	/** UUID do cookie HttpOnly `app-device` (server-side). */
	deviceCookie?: string | null
	/** Navegador e sistema, para a lista de sessões (`describeDevice`). */
	deviceName?: string | null
	/** Idioma do pedido, usado no e-mail quando a pessoa não escolheu um nas configurações. */
	locale?: AppLocale
}

const INVALID_CHALLENGE_MESSAGE = 'Invalid two-factor challenge'

/** Segundo passo do login: confere o código (ou um de recuperação) e só então abre a sessão. */
export default class VerifyTwoFactorLogin extends UseCaseMasterPort<Input, CompletedLogin> {
	constructor(private readonly emailService: EmailPort = getEmailService()) {
		super()
	}

	async validate(input: Input): Promise<void> {
		if (!input.challengeToken?.trim()) throw new ValidationError('Challenge token is required')
	}

	async execute(input: Input, injectables: Injectables): Promise<CompletedLogin> {
		requireTwoFactorKey()
		const challenge = await verifyTwoFactorChallenge(input.challengeToken.trim())

		const user = await new UserRepository(injectables.prisma).findByIdIncludingDeleted(challenge.userId)
		if (!user?.twoFactorEnabledAt) throw new UnauthorizedError(INVALID_CHALLENGE_MESSAGE)
		if (user.deletedAt && !isWithinAccountDeletionQuarantine(user.deletedAt)) {
			throw new UnauthorizedError(INVALID_CHALLENGE_MESSAGE)
		}

		// A senha que gerou o desafio não vale mais.
		if (challenge.revokedAtMs !== revocationStamp(user)) {
			throw new UnauthorizedError(INVALID_CHALLENGE_MESSAGE)
		}

		await consumeLoginSecondFactor(user.id, input, injectables.prisma)

		return completeLogin({
			user,
			deviceCookie: input.deviceCookie,
			deviceName: input.deviceName,
			locale: input.locale,
			injectables,
			emailService: this.emailService,
		})
	}
}
