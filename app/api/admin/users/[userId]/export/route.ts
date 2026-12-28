import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { writeAdminAudit } from '@/lib/admin/audit';
import { guardDestructive } from '@/lib/admin/guards';
import { redactExport } from '@/lib/admin/consoleData';
import { loadAdminUsers } from '@/lib/admin/usersServer';
import { logError } from '@/lib/logError';

type Params = { params: Promise<{ userId: string }> };

/** JSON export of one user's data. Secrets are removed before sending. */
export async function GET(req: NextRequest, ctx: Params) {
  const access = await requireAdmin(req, 'users.export');
  if (!access.ok) return access.response;
  if (access.role !== 'owner') {
    return NextResponse.json({ error: 'Only an owner can export user content.' }, { status: 403 });
  }
  const { userId } = await ctx.params;

  const guard = await guardDestructive(access.userId, 'export');
  if (guard) return guard;

  try {
    const { users, error } = await loadAdminUsers();
    if (error) return NextResponse.json({ error }, { status: 500 });
    const user = users.find((u) => u.id === userId);
    if (!user) return NextResponse.json({ error: 'That user was not found.' }, { status: 404 });

    const [settings, tasks, jobs, meetings, trips, credits, ledger, feedback, teamMembers] = await Promise.all([
      supabaseAdmin.from('user_settings').select('*').eq('user_id', userId).maybeSingle(),
      supabaseAdmin.from('tasks').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(2000),
      supabaseAdmin.from('jobs').select('*').eq('user_id', userId).limit(1000),
      supabaseAdmin.from('meetings').select('*').eq('user_id', userId).limit(1000),
      supabaseAdmin.from('trips').select('*').eq('user_id', userId).limit(500),
      supabaseAdmin.from('admin_credits').select('balance, updated_at').eq('user_id', userId).maybeSingle(),
      supabaseAdmin.from('admin_credit_ledger').select('id, delta, reason, created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(500),
      supabaseAdmin.from('feedback').select('id, message, page_context, created_at').eq('user_id', userId).limit(500),
      supabaseAdmin.from('team_members').select('team_id, role, status, joined_at').eq('user_id', userId),
    ]);

    const payload = redactExport({
      exportedAt: new Date().toISOString(),
      exportedBy: access.userId,
      profile: {
        id: user.id,
        email: user.email,
        createdAt: user.createdAt,
        status: user.status,
        role: user.role,
        plan: user.plan,
        teams: user.teams,
      },
      settings: settings.data || null,
      tasks: tasks.data || [],
      jobs: jobs.data || [],
      meetings: meetings.data || [],
      trips: trips.data || [],
      teamMemberships: teamMembers.data || [],
      credits: credits.data || null,
      creditLedger: ledger.data || [],
      feedback: feedback.data || [],
    });

    await writeAdminAudit({
      actorId: access.userId,
      action: 'users.export',
      targetType: 'user',
      targetId: userId,
      targetLabel: user.email || userId,
      metadata: {
        tasks: (tasks.data || []).length,
        jobs: (jobs.data || []).length,
        meetings: (meetings.data || []).length,
      },
    });

    const filename = `dokkit-user-${user.id.slice(0, 8)}-export.json`;
    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    await logError('server', 'admin:users:export', error, { userId }, access.userId);
    return NextResponse.json({ error: 'Could not export this user.' }, { status: 500 });
  }
}
