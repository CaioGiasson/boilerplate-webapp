import { getTurnstileConfig } from '@/config/env'
import { ForgotPasswordForm } from '@/components/auth/ForgotPasswordForm'

export default function ForgotPasswordPage() {
	return <ForgotPasswordForm captchaSiteKey={getTurnstileConfig()?.siteKey} />
}
