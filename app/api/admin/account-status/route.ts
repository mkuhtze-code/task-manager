import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { writeAdminAudit } from '@/lib/admin/audit';
import { guardDestructive, readJsonBody } from '@/lib/admin/guards';
import { canChangeAccountStatus, isSelfTarget } from '@/lib/admin/permissions';
import { loadAdminUsers } from '@/lib/admin/usersServer';
import { logError } from '@/lib/logError';

export async function GET(req: NextRequest) {
  const access = await requireAdmin(req);
  if (!access.ok) return access.response;

  const { data: authUsers, error: authError } = await supabaseAdmin.auth.admin.listUsers({
    page: 1,
    perPage: 1000,
  });
  if (authError) return NextResponse.json({ error: 'Could not load users.' }, { status: 500 });

  const { data: statuses, error: statusError } = await supabaseAdmin
    .from('account_status')
    .select('user_id, status');
  if (statusError) return NextResponse.json({ error: 'Could not load account status.' }, { status: 500 });

  const statusByUser = new Map((statuses || []).map((status) => [status.user_id, status]));
  const users = (authUsers?.users || []).map((user) => ({
    id: user.id,
    email: user.email || null,
    createdAt: user.created_at,
    status: (statusByUser.get(user.id)?.status as 'active' | 'terminated') || 'active',
  }));

  // Users page is the intentional place full emails are shown — audit the list.
  await writeAdminAudit({
    actorId: access.userId,
    action: 'users.list',
    metadata: { count: users.length },
  });

  return NextResponse.json({ users });
}

export async function POST(req: NextRequest) {
  const access = await requireAdmin(req, 'users.write');
  if (!access.ok) return access.response;

  const guard = await guardDestructive(access.userId, 'status');
  if (guard) return guard;

  const body = await readJsonBody(req);
  const userId = typeof body?.userId === 'string' ? body.userId : null;
  const status = body?.status === 'active' || body?.status === 'terminated' ? body.status : null;
  if (!userId || !status) {
    return NextResponse.json({ error: 'A user and valid status are required.' }, { status: 400 });
  }
  if (status === 'terminated' && isSelfTarget(access.userId, userId)) {
    return NextResponse.json(
      { error: 'An administrator cannot terminate their own account here.' },
      { status: 400 }
    );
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
    await logError('server', 'admin:account-status', error, { userId }, access.userId);
    return NextResponse.json({ error: 'Could not update account status.' }, { status: 500 });
  }
}
