export {
  sendEmail,
  isEmailConfigured,
  contactInbox,
  emailFrom,
  type SendEmailParams,
} from './resend';

export {
  contactReceivedUser,
  contactNotifyTeam,
  accountSignInLinkGenerated,
  billingPaymentFailedUser,
  billingWelcomeUser,
  teamInviteUser,
  teamTaskOffer,
  teamWorkAssigned,
  serverErrorDigestAdmin,
  serverErrorAlertAdmin,
  type ErrorDigestGroup,
} from './templates';

