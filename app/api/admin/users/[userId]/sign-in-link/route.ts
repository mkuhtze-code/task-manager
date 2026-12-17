import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { writeAdminAudit } from '@/lib/admin/audit';
import { guardDestructive } from '@/lib/admin/guards';
import { loadAdminUsers } from '@/lib/admin/usersServer';
import { logError } from '@/lib/logError';

type Params = { params: Promise<{ userId: string }> };

/**
 * Creates a one-time sign-in link for a user. The link is shown once to the
 * admin and is never written to the audit log or stored anywhere.
 */
export async function POST(req: NextRequest, ctx: Params) {
  const access = await requireAdmin(req, 'users.signin_link');
  if (!access.ok) return access.response;
  const { userId } = await ctx.params;

  const guard = await guardDestructive(access.userId, 'signin-link');
  if (guard) return guard;

  try {
    const { users, error } = await loadAdminUsers();
    if (error) return NextResponse.json({ error }, { status: 500 });
    const user = users.find((u) => u.id === userId);
    if (!user) return NextResponse.json({ error: 'That user was not found.' }, { status: 404 });
    if (!user.email) return NextResponse.json({ error: 'This account has no email address.' }, { status: 400 });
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

    await writeAdminAudit({
      actorId: access.userId,
      action: 'users.signin_link',
      targetType: 'user',
      targetId: userId,
      targetLabel: user.email,
      metadata: { created: true },
    });

    return NextResponse.json({ ok: true, link: data.properties.action_link });
  } catch (error) {
    await logError('server', 'admin:users:signin-link', error, { userId }, access.userId);
    return NextResponse.json({ error: 'Could not create a sign-in link.' }, { status: 500 });
  }
}
