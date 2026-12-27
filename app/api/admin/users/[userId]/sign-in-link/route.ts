import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { writeAdminAudit } from '@/lib/admin/audit';
import { cleanText, guardDestructive, readJsonBody } from '@/lib/admin/guards';
import { canMintSignInLink } from '@/lib/admin/permissions';
import { confirmationMatches } from '@/lib/admin/consoleData';
import { loadAdminUsers } from '@/lib/admin/usersServer';
import { isEmailConfigured, sendEmail, accountSignInLinkGenerated } from '@/lib/email';
import { logError } from '@/lib/logError';

type Params = { params: Promise<{ userId: string }> };

/**
 * Creates a one-time sign-in link for a user. Owner only, with a typed-email
 * confirmation. The target user is emailed a notice (without the link) and
 * the link itself is never written to the audit log or stored anywhere.
 */
export async function POST(req: NextRequest, ctx: Params) {
  const access = await requireAdmin(req, 'users.signin_link');
  if (!access.ok) return access.response;
  if (!canMintSignInLink(access.role)) {
    return NextResponse.json(
      { error: 'Only an owner can create a sign-in link.' },
      { status: 403 }
    );
  }
  const { userId } = await ctx.params;

  const guard = await guardDestructive(access.userId, 'signin-link');
  if (guard) return guard;

  const body = await readJsonBody(req);
  const typed = cleanText(body?.confirmEmail, 320);
  if (!typed) {
    return NextResponse.json(
      { error: 'Type the account email to confirm the sign-in link.' },
      { status: 400 }
    );
  }

  try {
    const { users, error } = await loadAdminUsers();
    if (error) return NextResponse.json({ error }, { status: 500 });
    const user = users.find((u) => u.id === userId);
    if (!user) return NextResponse.json({ error: 'That user was not found.' }, { status: 404 });
    if (!user.email) return NextResponse.json({ error: 'This account has no email address.' }, { status: 400 });
    if (!confirmationMatches({ typed, email: user.email, userId })) {
      return NextResponse.json({ error: 'The typed email does not match this account.' }, { status: 400 });
    }
    if (user.status !== 'active') {
      return NextResponse.json({ error: 'Reactivate this account before sending a sign-in link.' }, { status: 400 });
    }

    const { data, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
      type: 'magiclink',
      email: user.email,
    });
    if (linkError || !data?.properties?.action_link) {
      return NextResponse.json({ error: 'Could not create a sign-in link.' }, { status: 500 });
    }

    // Notify the affected user. Do not include the link in the email.
    let notified = false;
    if (isEmailConfigured()) {
      try {
        const content = accountSignInLinkGenerated({ at: new Date().toISOString() });
        const sent = await sendEmail({
          to: user.email,
          subject: content.subject,
          html: content.html,
          text: content.text,
          tags: [{ name: 'type', value: 'signin_link_notice' }],
        });
        notified = sent.ok;
        if (!sent.ok) {
          await logError('server', 'admin:users:signin-link:notice', new Error(sent.error || 'Email failed'), { userId }, access.userId);
        }
      } catch (noticeError) {
        await logError('server', 'admin:users:signin-link:notice', noticeError, { userId }, access.userId);
      }
    }

    await writeAdminAudit({
      actorId: access.userId,
      action: 'users.signin_link',
      targetType: 'user',
      targetId: userId,
      targetLabel: user.email,
      metadata: { created: true, confirmed: true, notified },
    });

    return NextResponse.json({ ok: true, link: data.properties.action_link, notified });
  } catch (error) {
    await logError('server', 'admin:users:signin-link', error, { userId }, access.userId);
    return NextResponse.json({ error: 'Could not create a sign-in link.' }, { status: 500 });
  }
}
