import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { writeAdminAudit } from '@/lib/admin/audit';
import { cleanText, guardDestructive, readJsonBody } from '@/lib/admin/guards';
import { confirmationMatches } from '@/lib/admin/consoleData';
import { isUserRole, isSelfTarget, wouldRemoveLastOwner } from '@/lib/admin/permissions';
import { loadAdminUsers } from '@/lib/admin/usersServer';
import { logError } from '@/lib/logError';

type Params = { params: Promise<{ userId: string }> };

const PLANS = ['free', 'premium', 'trusted_tester'] as const;
type Plan = (typeof PLANS)[number];

async function findUser(userId: string) {
  const { users, error } = await loadAdminUsers();
  if (error) return { user: null, users: [], error };
  return { user: users.find((u) => u.id === userId) || null, users, error: null };
}

export async function GET(req: NextRequest, ctx: Params) {
  const access = await requireAdmin(req);
  if (!access.ok) return access.response;
  const { userId } = await ctx.params;

  try {
    const { user, error } = await findUser(userId);
    if (error) return NextResponse.json({ error }, { status: 500 });
    if (!user) return NextResponse.json({ error: 'That user was not found.' }, { status: 404 });

    const [tasks, jobs, meetings, trips, credits, ledger, audit] = await Promise.all([
      supabaseAdmin.from('tasks').select('id, text, status, created_at, completed_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(200),
      supabaseAdmin.from('jobs').select('id, name, created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(200),
      supabaseAdmin.from('meetings').select('id, text, status, created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(200),
      supabaseAdmin.from('trips').select('id, name, created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(100),
      supabaseAdmin.from('admin_credits').select('balance, updated_at').eq('user_id', userId).maybeSingle(),
      supabaseAdmin.from('admin_credit_ledger').select('id, delta, reason, created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(10),
      supabaseAdmin.from('admin_audit_events').select('id, action, actor_id, created_at, metadata').eq('target_id', userId).order('created_at', { ascending: false }).limit(10),
    ]);

    const taskRows = (tasks.data || []) as any[];
    const jobRows = (jobs.data || []) as any[];
    const meetingRows = (meetings.data || []) as any[];
    const tripRows = (trips.data || []) as any[];

    const usage = {
      tasks: taskRows.length,
      tasksDone: taskRows.filter((t) => t.status === 'done').length,
      jobs: jobRows.length,
      meetings: meetingRows.length,
      trips: tripRows.length,
      captures: taskRows.filter((t) => t.created_at).length,
    };

    // Support sees counts and account metadata only, never content titles.
    const recentActivity = access.role === 'support'
      ? []
      : [
          ...taskRows.slice(0, 4).map((t) => ({ type: 'task', title: String(t.text || 'Task'), timestamp: t.completed_at || t.created_at })),
          ...jobRows.slice(0, 3).map((j) => ({ type: 'job', title: String(j.name || 'Job'), timestamp: j.created_at })),
          ...meetingRows.slice(0, 3).map((m) => ({ type: 'meeting', title: String(m.text || 'Meeting'), timestamp: m.created_at })),
          ...tripRows.slice(0, 2).map((tr) => ({ type: 'trip', title: String(tr.name || 'Trip'), timestamp: tr.created_at })),
        ]
          .filter((e) => e.timestamp)
          .sort((a, b) => (String(a.timestamp) < String(b.timestamp) ? 1 : -1))
          .slice(0, 8);

    await writeAdminAudit({
      actorId: access.userId,
      action: 'users.view',
      targetType: 'user',
      targetId: userId,
      targetLabel: user.email || userId,
      metadata: { email: user.email },
    });

    return NextResponse.json({
      user,
      usage,
      credits: { balance: credits.data?.balance ?? 0, updatedAt: credits.data?.updated_at ?? null },
      ledger: ledger.data || [],
      recentActivity,
      adminEvents: (audit.data || []).map((e: any) => ({
        id: e.id,
        action: e.action,
        timestamp: e.created_at,
        actorId: e.actor_id,
      })),
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    await logError('server', 'admin:users:detail', error, { userId }, access.userId);
    return NextResponse.json({ error: 'Could not load this user.' }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, ctx: Params) {
  const { userId } = await ctx.params;
  const body = await readJsonBody(req);
  if (!body) return NextResponse.json({ error: 'A JSON body is required.' }, { status: 400 });

  const wantsRole = body.role !== undefined;
  const wantsPlan = body.plan !== undefined;
  if (!wantsRole && !wantsPlan) {
    return NextResponse.json({ error: 'Choose a role or a plan to change.' }, { status: 400 });
  }

  const access = await requireAdmin(req, wantsRole ? 'roles.write' : 'users.write');
  if (!access.ok) return access.response;

  if (wantsRole) {
    const guard = await guardDestructive(access.userId, 'role');
    if (guard) return guard;
  }

  const { user, users, error } = await findUser(userId);
  if (error) return NextResponse.json({ error }, { status: 500 });
  if (!user) return NextResponse.json({ error: 'That user was not found.' }, { status: 404 });

  if (wantsRole) {
    const nextRole = body.role;
    if (!isUserRole(nextRole)) {
      return NextResponse.json({ error: 'Choose user, support, admin or owner.' }, { status: 400 });
    }
    if (isSelfTarget(access.userId, userId)) {
      return NextResponse.json({ error: 'You cannot change your own admin role.' }, { status: 400 });
    }
    const ownerCount = users.filter((u) => u.role === 'owner').length;
    if (
      wouldRemoveLastOwner({
        targetIsOwner: user.role === 'owner',
        ownerCount,
        nextIsOwner: nextRole === 'owner',
      })
    ) {
      return NextResponse.json({ error: 'The last owner cannot be demoted.' }, { status: 400 });
    }

    const before = { role: user.role };
    if (nextRole === 'user') {
      const { error: delError } = await supabaseAdmin.from('admins').delete().eq('user_id', userId);
      if (delError) return NextResponse.json({ error: 'Could not change this role.' }, { status: 500 });
    } else {
      const { error: upError } = await supabaseAdmin
        .from('admins')
        .upsert({ user_id: userId, role: nextRole }, { onConflict: 'user_id' });
      if (upError) return NextResponse.json({ error: 'Could not change this role.' }, { status: 500 });
    }
    await writeAdminAudit({
      actorId: access.userId,
      action: 'users.role_change',
      targetType: 'user',
      targetId: userId,
      targetLabel: user.email || userId,
      before,
      after: { role: nextRole },
    });
    if (!wantsPlan) {
      return NextResponse.json({ ok: true, role: nextRole });
    }
  }

  if (wantsPlan) {
    const nextPlan = body.plan;
    if (typeof nextPlan !== 'string' || !(PLANS as readonly string[]).includes(nextPlan)) {
      return NextResponse.json({ error: 'Choose Free, Dokkit or Trusted tester.' }, { status: 400 });
    }
    const before = { plan: user.plan };
    const { error: upError } = await supabaseAdmin
      .from('user_settings')
      .upsert({ user_id: userId, account_tier: nextPlan as Plan }, { onConflict: 'user_id' });
    if (upError) return NextResponse.json({ error: 'Could not change this plan.' }, { status: 500 });
    await writeAdminAudit({
      actorId: access.userId,
      action: 'users.plan_change',
      targetType: 'user',
      targetId: userId,
      targetLabel: user.email || userId,
      before,
      after: { plan: nextPlan },
    });
    return NextResponse.json({ ok: true, plan: nextPlan });
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest, ctx: Params) {
  const access = await requireAdmin(req, 'users.delete');
  if (!access.ok) return access.response;
  const { userId } = await ctx.params;

  const guard = await guardDestructive(access.userId, 'delete');
  if (guard) return guard;

  const body = await readJsonBody(req);
  const typed = cleanText(body?.confirmEmail, 320);
  if (!typed) {
    return NextResponse.json({ error: 'Type the account email to confirm the delete.' }, { status: 400 });
  }
  if (isSelfTarget(access.userId, userId)) {
    return NextResponse.json({ error: 'You cannot delete your own account.' }, { status: 400 });
  }

  const { user, users, error } = await findUser(userId);
  if (error) return NextResponse.json({ error }, { status: 500 });
  if (!user) return NextResponse.json({ error: 'That user was not found.' }, { status: 404 });

  if (!confirmationMatches({ typed, email: user.email, userId })) {
    return NextResponse.json({ error: 'The typed email does not match this account.' }, { status: 400 });
  }

  const ownerCount = users.filter((u) => u.role === 'owner').length;
  if (wouldRemoveLastOwner({ targetIsOwner: user.role === 'owner', ownerCount, nextIsOwner: false })) {
    return NextResponse.json({ error: 'The last owner cannot be deleted.' }, { status: 400 });
  }

  const { error: delError } = await supabaseAdmin.auth.admin.deleteUser(userId);
  if (delError) return NextResponse.json({ error: 'Could not delete this account.' }, { status: 500 });

  await writeAdminAudit({
    actorId: access.userId,
    action: 'users.delete',
    targetType: 'user',
    targetId: userId,
    targetLabel: user.email || userId,
    before: { email: user.email, role: user.role, plan: user.plan, status: user.status },
    after: null,
  });

  return NextResponse.json({ ok: true });
}
