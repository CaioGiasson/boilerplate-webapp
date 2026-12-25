import { getTurnstileConfig } from '@/config/env'
import { RegistrationClosed } from '@/components/auth/RegistrationClosed'
import { getDependencies } from '@/container/dependencies'
import { RegisterForm } from '@/components/auth/RegisterForm'

export default async function RegisterPage() {
	const { open } = await getDependencies().getRegistrationStatusUseCase.run()
	if (!open) return <RegistrationClosed />

	return <RegisterForm captchaSiteKey={getTurnstileConfig()?.siteKey} />
}
