import { getTurnstileConfig } from '@/config/env'
import { LoginForm } from '@/components/auth/LoginForm'

export default function LoginPage() {
	return <LoginForm captchaSiteKey={getTurnstileConfig()?.siteKey} />
}
