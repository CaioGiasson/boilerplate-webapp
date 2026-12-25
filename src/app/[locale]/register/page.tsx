import { getTurnstileConfig } from '@/config/env'
import { RegistrationClosed } from '@/components/auth/RegistrationClosed'
import { runWithoutTransaction } from '@/managers/Db.manager'
import { isLoginRestricted } from '@/useCases/shared/loginRestriction'
import { RegisterForm } from '@/components/auth/RegisterForm'

export default async function RegisterPage() {
	if (await runWithoutTransaction((prisma) => isLoginRestricted(prisma))) return <RegistrationClosed />

	return <RegisterForm captchaSiteKey={getTurnstileConfig()?.siteKey} />
}
