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
  teamWorkAssigned,
  serverErrorDigestAdmin,
  serverErrorAlertAdmin,
  type ErrorDigestGroup,
} from './templates';

