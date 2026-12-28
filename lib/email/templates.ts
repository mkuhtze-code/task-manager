
/** Plain, calm transactional templates — no marketing noise. */

function subjectText(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function wrap(bodyHtml: string): string {
  return `<!DOCTYPE html>
<html>
<body style="font-family: system-ui, -apple-system, Segoe UI, sans-serif; line-height: 1.5; color: #1a1a1a; max-width: 560px; margin: 0 auto; padding: 24px;">
${bodyHtml}
<p style="margin-top: 32px; font-size: 12px; color: #666;">Dokkit · <a href="https://dokkit.space">dokkit.space</a></p>
</body>
</html>`;
}

export function contactReceivedUser(params: {
  name?: string | null;
  messagePreview: string;
}): { subject: string; html: string; text: string } {
  const subject = 'We received your message';
  const greet = params.name ? `Hi ${params.name},` : 'Hi,';
  const text = `${greet}

Thanks for contacting Dokkit. We’ve received your message and will get back to you as soon as we can.

— Dokkit
support@dokkit.space`;
  const html = wrap(`
<p>${escapeHtml(greet)}</p>
<p>Thanks for contacting Dokkit. We’ve received your message and will get back to you as soon as we can.</p>
<p style="font-size:13px;color:#555;">If you need to add detail, reply to this email or write again from the app.</p>
`);
  return { subject, html, text };
}

export function contactNotifyTeam(params: {
  fromEmail: string | null;
  fromName?: string | null;
  subjectLine: string;
  message: string;
  userId?: string | null;
  pageContext?: string | null;
  anonymous: boolean;
}): { subject: string; html: string; text: string } {
  const who = params.anonymous
    ? 'Anonymous'
    : params.fromEmail || 'Unknown';
  const subject = subjectText(`[Dokkit contact] ${params.subjectLine.slice(0, 80)}`);
  const text = `New contact message

From: ${who}${params.fromName ? ` (${params.fromName})` : ''}
User id: ${params.userId || '—'}
Page: ${params.pageContext || '—'}
Anonymous: ${params.anonymous ? 'yes' : 'no'}

${params.message}
`;
  const html = wrap(`
<h2 style="font-size:16px;font-weight:600;">New contact message</h2>
<p><strong>From:</strong> ${escapeHtml(who)}${params.fromName ? ` (${escapeHtml(params.fromName)})` : ''}<br/>
<strong>User id:</strong> ${escapeHtml(params.userId || '—')}<br/>
<strong>Page:</strong> ${escapeHtml(params.pageContext || '—')}<br/>
<strong>Anonymous:</strong> ${params.anonymous ? 'yes' : 'no'}</p>
<pre style="white-space:pre-wrap;font-size:14px;background:#f6f5f1;padding:12px;border-radius:8px;">${escapeHtml(params.message)}</pre>
`);
  return { subject, html, text };
}

export function teamInviteUser(params: {
  teamName: string;
  role: 'admin' | 'member';
  accountUrl: string;
}): { subject: string; html: string; text: string } {
  const roleText = params.role === 'admin' ? 'an admin' : 'a member';
  const subject = subjectText(`You are invited to ${params.teamName} on Dokkit`);
  const text = `You have been invited to join ${params.teamName} as ${roleText}.

Open Account, then Teams, to accept:
${params.accountUrl}

If you were not expecting this invite, you can ignore this email.`;
  const html = wrap(`
<h2 style="font-size:16px;font-weight:600;">You are invited to ${escapeHtml(params.teamName)}</h2>
<p>You have been invited to join <strong>${escapeHtml(params.teamName)}</strong> as ${roleText}.</p>
<p><a href="${escapeHtml(params.accountUrl)}" style="display:inline-block;padding:10px 16px;border-radius:6px;background:#1f5f8b;color:#fff;text-decoration:none;">Open Account, then Teams</a></p>
<p style="font-size:13px;color:#555;">If you were not expecting this invite, you can ignore this email.</p>
`);
  return { subject, html, text };
}

export function teamTaskOffer(params: {
  teamName: string;
  title: string;
  fromName: string;
  todayUrl: string;
}): { subject: string; html: string; text: string } {
  const subject = subjectText(`${params.fromName} gave you a task in ${params.teamName}`);
  const text = `${params.fromName} offered you a task in ${params.teamName}:

${params.title}

It is waiting in your Today, marked new. Open it to accept or acknowledge it:
${params.todayUrl}

After you accept, the new mark goes and your team sees it as accepted in Teams.`;
  const html = wrap(`
<h2 style="font-size:16px;font-weight:600;">${escapeHtml(params.fromName)} gave you a task</h2>
<p><strong>${escapeHtml(params.title)}</strong></p>
<p>Team: ${escapeHtml(params.teamName)}. It is waiting in your Today, marked new.</p>
<p><a href="${escapeHtml(params.todayUrl)}" style="display:inline-block;padding:10px 16px;border-radius:6px;background:#1f5f8b;color:#fff;text-decoration:none;">Open Today</a></p>
<p style="font-size:13px;color:#555;">Accept it in Today so your team knows you saw it.</p>
`);
  return { subject, html, text };
}

export function teamWorkAssigned(params: {
  teamName: string;
  title: string;
  kind: 'job' | 'meeting';
  fromName: string;
  teamUrl: string;
}): { subject: string; html: string; text: string } {
  const noun = params.kind === 'job' ? 'job' : 'meeting';
  const place = params.kind === 'job' ? 'Jobs' : 'Meetings';
  const subject = subjectText(`${params.fromName} gave you a ${noun} in ${params.teamName}`);
  const text = `${params.fromName} gave you a ${noun} in ${params.teamName}:

${params.title}

It is now in your ${place} list:
${params.teamUrl}`;
  const html = wrap(`
<h2 style="font-size:16px;font-weight:600;">${escapeHtml(params.fromName)} gave you a ${noun}</h2>
<p><strong>${escapeHtml(params.title)}</strong></p>
<p>Team: ${escapeHtml(params.teamName)}. It is now in your ${place} list.</p>
<p><a href="${escapeHtml(params.teamUrl)}" style="display:inline-block;padding:10px 16px;border-radius:6px;background:#1f5f8b;color:#fff;text-decoration:none;">Open the team</a></p>
`);
  return { subject, html, text };
}

export type ErrorDigestGroup = {
  route: string;
  message: string;
  count: number;
};

/** Daily digest of new server errors, sent to the admin team. */
export function serverErrorDigestAdmin(params: {
  total: number;
  groups: ErrorDigestGroup[];
  hidden: number;
  windowHours: number;
  errorsUrl: string;
}): { subject: string; html: string; text: string } {
  const noun = params.total === 1 ? 'error' : 'errors';
  const subject = subjectText(`[Dokkit] ${params.total} new server ${noun} in the last ${params.windowHours}h`);
  const lines = params.groups.map(
    (group) =>
      `${group.count}x ${group.route || 'unknown route'}: ${group.message}`
  );
  if (params.hidden > 0) {
    lines.push(`...and ${params.hidden} more group${params.hidden === 1 ? '' : 's'}`);
  }
  const text = `${params.total} new server ${noun} in the last ${params.windowHours} hours. These rows are still unresolved.

${lines.join('\n')}

Open the admin Errors page:
${params.errorsUrl}
`;
  const items = params.groups
    .map(
      (group) =>
        `<li><strong>${group.count}x</strong> ${escapeHtml(group.route || 'unknown route')}<br/><span style="font-size:13px;color:#555;">${escapeHtml(group.message)}</span></li>`
    )
    .join('');
  const hiddenHtml =
    params.hidden > 0
      ? `<p style="font-size:13px;color:#555;">...and ${params.hidden} more group${params.hidden === 1 ? '' : 's'}.</p>`
      : '';
  const html = wrap(`
<h2 style="font-size:16px;font-weight:600;">${params.total} new server ${escapeHtml(noun)}</h2>
<p>New rows arrived in the last ${params.windowHours} hours and are still unresolved.</p>
<ul style="padding-left:18px;">${items}</ul>
${hiddenHtml}
<p><a href="${escapeHtml(params.errorsUrl)}" style="display:inline-block;padding:10px 16px;border-radius:6px;background:#1f5f8b;color:#fff;text-decoration:none;">Open the admin Errors page</a></p>
`);
  return { subject, html, text };
}

/** One route failed many times in a short window. Sent at once. */
export function serverErrorAlertAdmin(params: {
  route: string;
  count: number;
  windowMinutes: number;
  errorsUrl: string;
}): { subject: string; html: string; text: string } {
  const noun = params.count === 1 ? 'failure' : 'failures';
  const windowText =
    params.windowMinutes === 60 ? '1 hour' : `${params.windowMinutes} minutes`;
  const subject = subjectText(`[Dokkit] ${params.count} ${noun} on ${params.route} in the last ${windowText}`);
  const text = `The route ${params.route} failed ${params.count} times in the last ${windowText}. These rows are still unresolved.

Open the admin Errors page:
${params.errorsUrl}
`;
  const html = wrap(`
<h2 style="font-size:16px;font-weight:600;">${params.count} ${escapeHtml(noun)} on ${escapeHtml(params.route)}</h2>
<p>This route failed ${params.count} times in the last ${escapeHtml(windowText)}. These rows are still unresolved.</p>
<p><a href="${escapeHtml(params.errorsUrl)}" style="display:inline-block;padding:10px 16px;border-radius:6px;background:#1f5f8b;color:#fff;text-decoration:none;">Open the admin Errors page</a></p>
`);
  return { subject, html, text };
}

export function accountSignInLinkGenerated(params: {
  at: string;
}): { subject: string; html: string; text: string } {
  const subject = 'A Dokkit sign-in link was created for your account';
  const when = subjectText(params.at);
  const text = `A Dokkit owner created a one-time sign-in link for your account at ${when}.

If this was not expected, change your password and contact support@dokkit.space immediately.`;
  const html = wrap(`
<p>A Dokkit owner created a one-time sign-in link for your account at ${escapeHtml(when)}.</p>
<p>If this was not expected, change your password and contact support@dokkit.space immediately.</p>
`);
  return { subject, html, text };
}

export function billingPaymentFailedUser(params: {
  email: string;
}): { subject: string; html: string; text: string } {
  const subject = 'Payment issue with your Dokkit plan';
  const text = `Hi,

We couldn’t process a payment for your Dokkit plan. Please update your payment method so your access continues without interruption.

Manage billing: open Dokkit → Account → Billing

— Dokkit
support@dokkit.space`;
  const html = wrap(`
<p>Hi,</p>
<p>We couldn’t process a payment for your Dokkit plan. Please update your payment method so your access continues without interruption.</p>
<p><strong>Manage billing:</strong> Dokkit → Account → Billing</p>
`);
  return { subject, html, text };
}

export function billingWelcomeUser(): {
  subject: string;
  html: string;
  text: string;
} {
  const subject = 'Your Dokkit plan is active';
  const text = `Hi,

Thanks for subscribing. Your Dokkit plan is active — Jobs, Meetings, and Travel are available on your account.

Manage billing anytime from Account → Billing.

— Dokkit`;
  const html = wrap(`
<p>Hi,</p>
<p>Thanks for subscribing. Your Dokkit plan is active — Jobs, Meetings, and Travel are available on your account.</p>
<p>Manage billing anytime from <strong>Account → Billing</strong>.</p>
`);
  return { subject, html, text };
}
