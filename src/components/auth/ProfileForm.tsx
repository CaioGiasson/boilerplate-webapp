'use client'

import { useTranslations } from 'next-intl'
import { AccordionGroup, ImageCropModal } from '@/design-system'
import { ProfileBasicsSection } from '@/components/auth/ProfileBasicsSection'
import { ProfileVerificationSection } from '@/components/auth/ProfileVerificationSection'
import { ProfileEmailSection } from '@/components/auth/ProfileEmailSection'
import { ProfilePasswordSection } from '@/components/auth/ProfilePasswordSection'
import { ProfileStatisticsSection } from '@/components/auth/ProfileStatisticsSection'
import { ProfileGoogleSection } from '@/components/auth/ProfileGoogleSection'
import { ProfileTwoFactorSection } from '@/components/auth/ProfileTwoFactorSection'
import { ProfileSessionsSection } from '@/components/auth/ProfileSessionsSection'
import { ProfileDeleteAccountSection } from '@/components/auth/ProfileDeleteAccountSection'
import { useAuth } from '@/components/auth/AuthProvider'
import { useProfileForm } from '@/components/auth/useProfileForm'

/** Outra conta aberta em outra aba remonta a tela: senha digitada e foto pendente não passam de uma conta para a outra. */
export function ProfileForm({ storeEnabled }: { storeEnabled: boolean }) {
	const { user } = useAuth()
	return <ProfileFormContent key={user?.id} storeEnabled={storeEnabled} />
}

function ProfileFormContent({ storeEnabled }: { storeEnabled: boolean }) {
	const profile = useProfileForm()
	const t = useTranslations('profile')

	if (!profile.ready) {
		return null
	}

	return (
		<div className="mx-auto w-full max-w-2xl space-y-6 p-4 sm:p-6" data-testid="profile-page">
			<ProfileBasicsSection
				user={profile.user}
				name={profile.name}
				setName={profile.setName}
				nickname={profile.nickname}
				setNickname={profile.setNickname}
				nicknameStatus={profile.nicknameStatus}
				saving={profile.saving}
				exporting={profile.exporting}
				photoInputRef={profile.photoInputRef}
				visiblePhotoUrl={profile.visiblePhotoUrl}
				onPhotoChange={profile.onPhotoChange}
				openPhotoPicker={profile.openPhotoPicker}
				markPhotoRemoved={profile.markPhotoRemoved}
				saveProfile={profile.saveProfile}
				downloadMyData={profile.downloadMyData}
			/>

			<ImageCropModal
				open={profile.cropSourceUrl !== null}
				imageSrc={profile.cropSourceUrl}
				aspect={1}
				title={t('cropPhotoTitle')}
				confirmLabel={t('cropPhotoConfirm')}
				cancelLabel={t('cropPhotoCancel')}
				zoomLabel={t('cropPhotoZoom')}
				onCancel={profile.cancelPhotoCrop}
				onConfirm={(area) => void profile.confirmPhotoCrop(area)}
			/>

			<AccordionGroup value={profile.openAccordion} onValueChange={profile.setOpenAccordion}>
				<ProfileVerificationSection
					user={profile.user}
					isVerified={profile.isVerified}
					verificationToken={profile.verificationToken}
					setVerificationToken={profile.setVerificationToken}
					resendingVerification={profile.resendingVerification}
					confirmingVerification={profile.confirmingVerification}
					resendVerification={profile.resendVerification}
					confirmVerificationToken={profile.confirmVerificationToken}
				/>

				<ProfileEmailSection
					user={profile.user}
					isVerified={profile.isVerified}
					emailChangeInProgress={profile.emailChangeInProgress}
					newEmail={profile.newEmail}
					setNewEmail={profile.setNewEmail}
					emailChangePassword={profile.emailChangePassword}
					setEmailChangePassword={profile.setEmailChangePassword}
					changingEmail={profile.changingEmail}
					saveEmailChange={profile.saveEmailChange}
				/>

				<ProfilePasswordSection
					currentPassword={profile.currentPassword}
					setCurrentPassword={profile.setCurrentPassword}
					newPassword={profile.newPassword}
					setNewPassword={profile.setNewPassword}
					newPasswordConfirmation={profile.newPasswordConfirmation}
					setNewPasswordConfirmation={profile.setNewPasswordConfirmation}
					newPasswordError={profile.newPasswordError}
					setNewPasswordError={profile.setNewPasswordError}
					newPasswordConfirmationError={profile.newPasswordConfirmationError}
					setNewPasswordConfirmationError={profile.setNewPasswordConfirmationError}
					saving={profile.saving}
					resolvePasswordError={profile.resolvePasswordError}
					savePassword={profile.savePassword}
				/>

				<ProfileGoogleSection />

				<ProfileTwoFactorSection />

				<ProfileStatisticsSection
					storeEnabled={storeEnabled}
					statisticsLoading={profile.statisticsLoading}
					statisticsLoaded={profile.statisticsLoaded}
					statisticsFileCount={profile.statisticsFileCount}
					statisticsUsedMegabytes={profile.statisticsUsedMegabytes}
					statisticsUsedPercent={profile.statisticsUsedPercent}
				/>

				<ProfileSessionsSection
					sessions={profile.sessions}
					sessionsLoading={profile.sessionsLoading}
					sessionsLoaded={profile.sessionsLoaded}
					revokingSessionId={profile.revokingSessionId}
					revokingOthers={profile.revokingOthers}
					hasOtherSessions={profile.hasOtherSessions}
					revokeSession={profile.revokeSession}
					revokeOthers={profile.revokeOthers}
					formatSessionDate={profile.formatSessionDate}
				/>

				<ProfileDeleteAccountSection
					user={profile.user}
					deleteConfirm={profile.deleteConfirm}
					setDeleteConfirm={profile.setDeleteConfirm}
					deletePassword={profile.deletePassword}
					setDeletePassword={profile.setDeletePassword}
					deleting={profile.deleting}
					deleteConfirmWord={profile.deleteConfirmWord}
					onDeleteAccount={profile.onDeleteAccount}
				/>
			</AccordionGroup>
		</div>
	)
}
