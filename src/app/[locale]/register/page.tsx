import { getTurnstileConfig } from '@/config/env'
import { RegisterForm } from '@/components/auth/RegisterForm'

export default function RegisterPage() {
	return <RegisterForm captchaSiteKey={getTurnstileConfig()?.siteKey} />
}
