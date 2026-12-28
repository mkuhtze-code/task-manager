import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { writeAdminAudit } from '@/lib/admin/audit';
import { guardDestructive, readJsonBody } from '@/lib/admin/guards';
import { canChangeAccountStatus, isSelfTarget } from '@/lib/admin/permissions';
import { loadAdminUsers } from '@/lib/admin/usersServer';
import { logError } from '@/lib/logError';

type Params = { params: Promise<{ userId: string }> };

/** Suspend (terminate) or reactivate a user account. */
export async function POST(req: NextRequest, ctx: Params) {
  const access = await requireAdmin(req, 'users.write');
  if (!access.ok) return access.response;
  const { userId } = await ctx.params;

  const guard = await guardDestructive(access.userId, 'status');
  if (guard) return guard;

  const body = await readJsonBody(req);
  const status = body?.status === 'active' || body?.status === 'terminated' ? body.status : null;
  if (!status) return NextResponse.json({ error: 'Choose suspend or reactivate.' }, { status: 400 });
  if (status === 'terminated' && isSelfTarget(access.userId, userId)) {
    return NextResponse.json({ error: 'You cannot suspend your own account.' }, { status: 400 });
  }

  try {
    const { users, error } = await loadAdminUsers();
    if (error) return NextResponse.json({ error }, { status: 500 });
    const user = users.find((u) => u.id === userId);
    if (!user) return NextResponse.json({ error: 'That user was not found.' }, { status: 404 });
    if (!canChangeAccountStatus(access.role, user.role)) {
      return NextResponse.json(
        { error: 'Only an owner can suspend or reactivate an admin or owner.' },
        { status: 403 }
      );
    }
    if (user.status === status) {
      return NextResponse.json({ ok: true, status, unchanged: true });
    }

    const now = new Date().toISOString();
    const { data: existing } = await supabaseAdmin
      .from('account_status')
      .select('user_id')
      .eq('user_id', userId)
      .maybeSingle();

    if (existing) {
      const { error: upError } = await supabaseAdmin
        .from('account_status')
        .update({ status, updated_at: now })
        .eq('user_id', userId);
      if (upError) return NextResponse.json({ error: 'Could not update account status.' }, { status: 500 });
    } else {
      const { error: inError } = await supabaseAdmin
        .from('account_status')
        .insert({ user_id: userId, status, updated_at: now });
      if (inError) return NextResponse.json({ error: 'Could not update account status.' }, { status: 500 });
    }

    if (status === 'terminated') await supabaseAdmin.auth.admin.signOut(userId, 'global');

    await writeAdminAudit({
      actorId: access.userId,
      action: 'users.status_change',
      targetType: 'user',
      targetId: userId,
      targetLabel: user.email || userId,
      before: { status: user.status },
      after: { status },
      metadata: { status },
    });

    return NextResponse.json({ ok: true, status });
  } catch (error) {
    await logError('server', 'admin:users:status', error, { userId }, access.userId);
    return NextResponse.json({ error: 'Could not update account status.' }, { status: 500 });
  }
}
