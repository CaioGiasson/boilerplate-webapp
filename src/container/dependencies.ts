import UseCaseMasterPort from '@/masterPorts/UseCase.masterport'
import ExampleService from '@/services/Example/Example.service'
import RecoverOrGenerateExample from '@/useCases/recoverOrGenerateExample.usecase'
import RegisterUser from '@/useCases/registerUser.usecase'
import LoginUser from '@/useCases/loginUser.usecase'
import LogoutUser from '@/useCases/logoutUser.usecase'
import CheckNicknameAvailability from '@/useCases/checkNicknameAvailability.usecase'
import GetUserProfile from '@/useCases/getUserProfile.usecase'
import UpdateUserProfile from '@/useCases/updateUserProfile.usecase'
import ChangeUserPassword from '@/useCases/changeUserPassword.usecase'
import UploadUserPhoto from '@/useCases/uploadUserPhoto.usecase'
import SetUserSetting from '@/useCases/setUserSetting.usecase'
import ExportUserData from '@/useCases/exportUserData.usecase'
import DeleteUserAccount from '@/useCases/deleteUserAccount.usecase'
import CancelAccountDeletion from '@/useCases/cancelAccountDeletion.usecase'
import KeepAccountDeletion from '@/useCases/keepAccountDeletion.usecase'
import GetRegistrationStatus from '@/useCases/getRegistrationStatus.usecase'
import GetAccountDeletionStatus from '@/useCases/getAccountDeletionStatus.usecase'
import SendEmailVerification from '@/useCases/sendEmailVerification.usecase'
import ConfirmEmailChallenge from '@/useCases/confirmEmailChallenge.usecase'
import RequestEmailChange from '@/useCases/requestEmailChange.usecase'
import ForgotPassword from '@/useCases/forgotPassword.usecase'
import ResetPassword from '@/useCases/resetPassword.usecase'
import ListUserSessions from '@/useCases/listUserSessions.usecase'
import CompleteFileUpload from '@/useCases/completeFileUpload.usecase'
import DiscardFileUpload from '@/useCases/discardFileUpload.usecase'
import RequestFileUpload from '@/useCases/requestFileUpload.usecase'
import GetUserStorageStats from '@/useCases/getUserStorageStats.usecase'
import RevokeUserSession from '@/useCases/revokeUserSession.usecase'
import RevokeOtherUserSessions from '@/useCases/revokeOtherUserSessions.usecase'
import StartGoogleOAuth from '@/useCases/startGoogleOAuth.usecase'
import HandleGoogleOAuthCallback from '@/useCases/handleGoogleOAuthCallback.usecase'
import CompleteGoogleRegistration from '@/useCases/completeGoogleRegistration.usecase'
import LinkGoogleAccount from '@/useCases/linkGoogleAccount.usecase'
import SummarizeText from '@/useCases/summarizeText.usecase'
import CreateImpersonationToken from '@/useCases/createImpersonationToken.usecase'
import ConsumeImpersonationToken from '@/useCases/consumeImpersonationToken.usecase'
import ListAdminUsers from '@/useCases/listAdminUsers.usecase'
import ListAuditEvents from '@/useCases/listAuditEvents.usecase'
import GetTwoFactorStatus from '@/useCases/getTwoFactorStatus.usecase'
import BeginTwoFactorSetup from '@/useCases/beginTwoFactorSetup.usecase'
import EnableTwoFactor from '@/useCases/enableTwoFactor.usecase'
import UnlinkGoogleAccount from '@/useCases/unlinkGoogleAccount.usecase'
import DisableTwoFactor from '@/useCases/disableTwoFactor.usecase'
import RegenerateRecoveryCodes from '@/useCases/regenerateRecoveryCodes.usecase'
import VerifyTwoFactorLogin from '@/useCases/verifyTwoFactorLogin.usecase'
import CreateNotification from '@/useCases/createNotification.usecase'
import ListNotifications from '@/useCases/listNotifications.usecase'
import MarkNotificationRead from '@/useCases/markNotificationRead.usecase'
import MarkAllNotificationsRead from '@/useCases/markAllNotificationsRead.usecase'
import RegisterPushSubscription from '@/useCases/registerPushSubscription.usecase'
import UnregisterPushSubscription from '@/useCases/unregisterPushSubscription.usecase'
import SendTestPushNotification from '@/useCases/sendTestPushNotification.usecase'
import ReportContent from '@/useCases/reportContent.usecase'
import ListModerationCases from '@/useCases/listModerationCases.usecase'
import GetModerationCase from '@/useCases/getModerationCase.usecase'
import DecideModeration from '@/useCases/decideModeration.usecase'
import GetModerationAppeal from '@/useCases/getModerationAppeal.usecase'
import AppealModeration from '@/useCases/appealModeration.usecase'
import { getWebPushService } from '@/services/WebPush/WebPush.service'
import StartCheckout from '@/useCases/startCheckout.usecase'
import RefreshPurchase from '@/useCases/refreshPurchase.usecase'
import ListPurchases from '@/useCases/listPurchases.usecase'
import ListAdminPurchases from '@/useCases/listAdminPurchases.usecase'
import RefundPurchase from '@/useCases/refundPurchase.usecase'
import ProcessBillingWebhook from '@/useCases/processBillingWebhook.usecase'
import SweepBilling from '@/useCases/sweepBilling.usecase'
import SyncPurchase from '@/useCases/syncPurchase.usecase'
import GetSubscription from '@/useCases/getSubscription.usecase'
import OpenBillingPortal from '@/useCases/openBillingPortal.usecase'
import StartSubscription from '@/useCases/startSubscription.usecase'
import SyncSubscription from '@/useCases/syncSubscription.usecase'
import type { CaptchaPort } from '@/services/Captcha/captcha.port'
import { getCaptchaService } from '@/services/Captcha/Turnstile.service'
import type { WebPushPort } from '@/services/WebPush/webPush.port'
import AIService, { getAIService } from '@/services/AI/AI.service'

export type AppDependencies = {
	exampleService: ExampleService
	recoverOrGenerateExampleUseCase: RecoverOrGenerateExample
	registerUserUseCase: RegisterUser
	loginUserUseCase: LoginUser
	logoutUserUseCase: LogoutUser
	checkNicknameAvailabilityUseCase: CheckNicknameAvailability
	getUserProfileUseCase: GetUserProfile
	updateUserProfileUseCase: UpdateUserProfile
	changeUserPasswordUseCase: ChangeUserPassword
	uploadUserPhotoUseCase: UploadUserPhoto
	setUserSettingUseCase: SetUserSetting
	exportUserDataUseCase: ExportUserData
	deleteUserAccountUseCase: DeleteUserAccount
	cancelAccountDeletionUseCase: CancelAccountDeletion
	keepAccountDeletionUseCase: KeepAccountDeletion
	getAccountDeletionStatusUseCase: GetAccountDeletionStatus
	getRegistrationStatusUseCase: GetRegistrationStatus
	sendEmailVerificationUseCase: SendEmailVerification
	confirmEmailChallengeUseCase: ConfirmEmailChallenge
	requestEmailChangeUseCase: RequestEmailChange
	forgotPasswordUseCase: ForgotPassword
	resetPasswordUseCase: ResetPassword
	listUserSessionsUseCase: ListUserSessions
	getUserStorageStatsUseCase: GetUserStorageStats
	requestFileUploadUseCase: RequestFileUpload
	completeFileUploadUseCase: CompleteFileUpload
	discardFileUploadUseCase: DiscardFileUpload
	revokeUserSessionUseCase: RevokeUserSession
	revokeOtherUserSessionsUseCase: RevokeOtherUserSessions
	startGoogleOAuthUseCase: StartGoogleOAuth
	handleGoogleOAuthCallbackUseCase: HandleGoogleOAuthCallback
	completeGoogleRegistrationUseCase: CompleteGoogleRegistration
	linkGoogleAccountUseCase: LinkGoogleAccount
	aiService: AIService
	summarizeTextUseCase: SummarizeText
	createImpersonationTokenUseCase: CreateImpersonationToken
	consumeImpersonationTokenUseCase: ConsumeImpersonationToken
	listAdminUsersUseCase: ListAdminUsers
	listAuditEventsUseCase: ListAuditEvents
	getTwoFactorStatusUseCase: GetTwoFactorStatus
	beginTwoFactorSetupUseCase: BeginTwoFactorSetup
	enableTwoFactorUseCase: EnableTwoFactor
	disableTwoFactorUseCase: DisableTwoFactor
	unlinkGoogleAccountUseCase: UnlinkGoogleAccount
	regenerateRecoveryCodesUseCase: RegenerateRecoveryCodes
	verifyTwoFactorLoginUseCase: VerifyTwoFactorLogin
	webPushService: WebPushPort
	captchaService: CaptchaPort
	createNotificationUseCase: CreateNotification
	listNotificationsUseCase: ListNotifications
	markNotificationReadUseCase: MarkNotificationRead
	markAllNotificationsReadUseCase: MarkAllNotificationsRead
	registerPushSubscriptionUseCase: RegisterPushSubscription
	unregisterPushSubscriptionUseCase: UnregisterPushSubscription
	sendTestPushNotificationUseCase: SendTestPushNotification
	reportContentUseCase: ReportContent
	listModerationCasesUseCase: ListModerationCases
	getModerationCaseUseCase: GetModerationCase
	decideModerationUseCase: DecideModeration
	getModerationAppealUseCase: GetModerationAppeal
	appealModerationUseCase: AppealModeration
	startCheckoutUseCase: StartCheckout
	refreshPurchaseUseCase: RefreshPurchase
	listPurchasesUseCase: ListPurchases
	listAdminPurchasesUseCase: ListAdminPurchases
	refundPurchaseUseCase: RefundPurchase
	processBillingWebhookUseCase: ProcessBillingWebhook
	sweepBillingUseCase: SweepBilling
	syncPurchaseUseCase: SyncPurchase
	syncSubscriptionUseCase: SyncSubscription
	getSubscriptionUseCase: GetSubscription
	openBillingPortalUseCase: OpenBillingPortal
	startSubscriptionUseCase: StartSubscription
}

let cachedDependencies: AppDependencies | null = null

export function getDependencies(): AppDependencies {
	if (cachedDependencies) {
		return cachedDependencies
	}

	const exampleService = new ExampleService()
	const recoverOrGenerateExampleUseCase = new RecoverOrGenerateExample(exampleService)
	const registerUserUseCase = new RegisterUser()
	const loginUserUseCase = new LoginUser()
	const logoutUserUseCase = new LogoutUser()
	const checkNicknameAvailabilityUseCase = new CheckNicknameAvailability()
	const getUserProfileUseCase = new GetUserProfile()
	const updateUserProfileUseCase = new UpdateUserProfile()
	const changeUserPasswordUseCase = new ChangeUserPassword()
	const uploadUserPhotoUseCase = new UploadUserPhoto()
	const setUserSettingUseCase = new SetUserSetting()
	const exportUserDataUseCase = new ExportUserData()
	const deleteUserAccountUseCase = new DeleteUserAccount()
	const cancelAccountDeletionUseCase = new CancelAccountDeletion()
	const keepAccountDeletionUseCase = new KeepAccountDeletion()
	const getAccountDeletionStatusUseCase = new GetAccountDeletionStatus()
	const getRegistrationStatusUseCase = new GetRegistrationStatus()
	const sendEmailVerificationUseCase = new SendEmailVerification()
	const confirmEmailChallengeUseCase = new ConfirmEmailChallenge()
	const requestEmailChangeUseCase = new RequestEmailChange()
	const forgotPasswordUseCase = new ForgotPassword()
	const resetPasswordUseCase = new ResetPassword()
	const listUserSessionsUseCase = new ListUserSessions()
	const getUserStorageStatsUseCase = new GetUserStorageStats()
	const requestFileUploadUseCase = new RequestFileUpload()
	const completeFileUploadUseCase = new CompleteFileUpload()
	const discardFileUploadUseCase = new DiscardFileUpload()
	const revokeUserSessionUseCase = new RevokeUserSession()
	const revokeOtherUserSessionsUseCase = new RevokeOtherUserSessions()
	const startGoogleOAuthUseCase = new StartGoogleOAuth()
	const handleGoogleOAuthCallbackUseCase = new HandleGoogleOAuthCallback()
	const completeGoogleRegistrationUseCase = new CompleteGoogleRegistration()
	const linkGoogleAccountUseCase = new LinkGoogleAccount()
	const aiService = getAIService()
	const summarizeTextUseCase = new SummarizeText(aiService)
	const createImpersonationTokenUseCase = new CreateImpersonationToken()
	const consumeImpersonationTokenUseCase = new ConsumeImpersonationToken()
	const listAdminUsersUseCase = new ListAdminUsers()
	const listAuditEventsUseCase = new ListAuditEvents()
	const getTwoFactorStatusUseCase = new GetTwoFactorStatus()
	const beginTwoFactorSetupUseCase = new BeginTwoFactorSetup()
	const enableTwoFactorUseCase = new EnableTwoFactor()
	const disableTwoFactorUseCase = new DisableTwoFactor()
	const unlinkGoogleAccountUseCase = new UnlinkGoogleAccount()
	const regenerateRecoveryCodesUseCase = new RegenerateRecoveryCodes()
	const verifyTwoFactorLoginUseCase = new VerifyTwoFactorLogin()
	const webPushService = getWebPushService()
	const captchaService = getCaptchaService()
	const createNotificationUseCase = new CreateNotification(webPushService)
	const listNotificationsUseCase = new ListNotifications()
	const markNotificationReadUseCase = new MarkNotificationRead()
	const markAllNotificationsReadUseCase = new MarkAllNotificationsRead()
	const registerPushSubscriptionUseCase = new RegisterPushSubscription(webPushService)
	const unregisterPushSubscriptionUseCase = new UnregisterPushSubscription()
	const sendTestPushNotificationUseCase = new SendTestPushNotification(createNotificationUseCase, webPushService)
	const reportContentUseCase = new ReportContent()
	const listModerationCasesUseCase = new ListModerationCases()
	const getModerationCaseUseCase = new GetModerationCase()
	const decideModerationUseCase = new DecideModeration(createNotificationUseCase)
	const getModerationAppealUseCase = new GetModerationAppeal()
	const appealModerationUseCase = new AppealModeration()
	const syncPurchaseUseCase = new SyncPurchase(createNotificationUseCase)
	const syncSubscriptionUseCase = new SyncSubscription(createNotificationUseCase)
	const getSubscriptionUseCase = new GetSubscription(syncSubscriptionUseCase)
	const openBillingPortalUseCase = new OpenBillingPortal()
	const startSubscriptionUseCase = new StartSubscription(syncSubscriptionUseCase)
	const startCheckoutUseCase = new StartCheckout(syncPurchaseUseCase)
	const refreshPurchaseUseCase = new RefreshPurchase(syncPurchaseUseCase)
	const listPurchasesUseCase = new ListPurchases()
	const listAdminPurchasesUseCase = new ListAdminPurchases()
	const refundPurchaseUseCase = new RefundPurchase(syncPurchaseUseCase)
	const processBillingWebhookUseCase = new ProcessBillingWebhook(syncPurchaseUseCase, syncSubscriptionUseCase)
	const sweepBillingUseCase = new SweepBilling(syncPurchaseUseCase, syncSubscriptionUseCase)

	cachedDependencies = {
		exampleService,
		recoverOrGenerateExampleUseCase,
		registerUserUseCase,
		loginUserUseCase,
		logoutUserUseCase,
		checkNicknameAvailabilityUseCase,
		getUserProfileUseCase,
		updateUserProfileUseCase,
		changeUserPasswordUseCase,
		uploadUserPhotoUseCase,
		setUserSettingUseCase,
		exportUserDataUseCase,
		deleteUserAccountUseCase,
		cancelAccountDeletionUseCase,
		keepAccountDeletionUseCase,
		getAccountDeletionStatusUseCase,
		getRegistrationStatusUseCase,
		sendEmailVerificationUseCase,
		confirmEmailChallengeUseCase,
		requestEmailChangeUseCase,
		forgotPasswordUseCase,
		resetPasswordUseCase,
		listUserSessionsUseCase,
		getUserStorageStatsUseCase,
		requestFileUploadUseCase,
		completeFileUploadUseCase,
		discardFileUploadUseCase,
		revokeUserSessionUseCase,
		revokeOtherUserSessionsUseCase,
		startGoogleOAuthUseCase,
		handleGoogleOAuthCallbackUseCase,
		completeGoogleRegistrationUseCase,
		linkGoogleAccountUseCase,
		aiService,
		summarizeTextUseCase,
		createImpersonationTokenUseCase,
		consumeImpersonationTokenUseCase,
		listAdminUsersUseCase,
		listAuditEventsUseCase,
		getTwoFactorStatusUseCase,
		beginTwoFactorSetupUseCase,
		enableTwoFactorUseCase,
		disableTwoFactorUseCase,
		unlinkGoogleAccountUseCase,
		regenerateRecoveryCodesUseCase,
		verifyTwoFactorLoginUseCase,
		webPushService,
		captchaService,
		createNotificationUseCase,
		listNotificationsUseCase,
		markNotificationReadUseCase,
		markAllNotificationsReadUseCase,
		registerPushSubscriptionUseCase,
		unregisterPushSubscriptionUseCase,
		sendTestPushNotificationUseCase,
		reportContentUseCase,
		listModerationCasesUseCase,
		getModerationCaseUseCase,
		decideModerationUseCase,
		getModerationAppealUseCase,
		appealModerationUseCase,
		startCheckoutUseCase,
		refreshPurchaseUseCase,
		listPurchasesUseCase,
		listAdminPurchasesUseCase,
		refundPurchaseUseCase,
		processBillingWebhookUseCase,
		sweepBillingUseCase,
		syncPurchaseUseCase,
		syncSubscriptionUseCase,
		getSubscriptionUseCase,
		openBillingPortalUseCase,
		startSubscriptionUseCase,
	}
	nameUseCases(cachedDependencies)

	return cachedDependencies
}

/** O build encurta o nome das classes. O nome da propriedade fica, e é ele que vai para o log. */
function nameUseCases(dependencies: AppDependencies): void {
	for (const [key, dependency] of Object.entries(dependencies)) {
		if (dependency instanceof UseCaseMasterPort) {
			dependency.logName = key.charAt(0).toUpperCase() + key.slice(1).replace(/UseCase$/, '')
		}
	}
}
