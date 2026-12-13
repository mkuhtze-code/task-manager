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
  billingPaymentFailedUser,
  billingWelcomeUser,
  teamInviteUser,
  teamTaskOffer,
  serverErrorDigestAdmin,
  serverErrorAlertAdmin,
  type ErrorDigestGroup,
} from './templates';

