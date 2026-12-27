import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { writeAdminAudit } from '@/lib/admin/audit';
import { loadAdminUsers } from '@/lib/admin/usersServer';
import { logError } from '@/lib/logError';

type Params = { params: Promise<{ userId: string }> };

/**
 * Safe read-only view of a user's data. Counts, labels and dates only.
 * No tokens, no media content and no write path. There is no act-as-user login.
 */
export async function GET(req: NextRequest, ctx: Params) {
  const access = await requireAdmin(req);
  if (!access.ok) return access.response;
  const { userId } = await ctx.params;

  try {
    const { users, error } = await loadAdminUsers();
    if (error) return NextResponse.json({ error }, { status: 500 });
    const user = users.find((u) => u.id === userId);
    if (!user) return NextResponse.json({ error: 'That user was not found.' }, { status: 404 });

    const [tasks, jobs, meetings, trips, counts] = await Promise.all([
      supabaseAdmin.from('tasks').select('id, text, status, created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(10),
      supabaseAdmin.from('jobs').select('id, name, created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(10),
      supabaseAdmin.from('meetings').select('id, text, status, created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(10),
      supabaseAdmin.from('trips').select('id, name, start_date, end_date, created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(10),
      Promise.all([
        supabaseAdmin.from('tasks').select('id', { count: 'exact', head: true }).eq('user_id', userId),
        supabaseAdmin.from('jobs').select('id', { count: 'exact', head: true }).eq('user_id', userId),
        supabaseAdmin.from('meetings').select('id', { count: 'exact', head: true }).eq('user_id', userId),
        supabaseAdmin.from('trips').select('id', { count: 'exact', head: true }).eq('user_id', userId),
      ]),
    ]);

    await writeAdminAudit({
      actorId: access.userId,
      action: 'users.data_view',
      targetType: 'user',
      targetId: userId,
      targetLabel: user.email || userId,
      metadata: { readOnly: true },
    });

    return NextResponse.json({
      readOnly: true,
      note: 'Read-only. No tokens, files or message bodies are shown. Nothing here can change the user\u2019s data.',
      user: { id: user.id, email: user.email, plan: user.plan, role: user.role, teams: user.teams },
      counts: {
        tasks: counts[0].count ?? 0,
        jobs: counts[1].count ?? 0,
        meetings: counts[2].count ?? 0,
        trips: counts[3].count ?? 0,
      },
      // Support sees counts and account metadata only, never content titles.
      recent: access.role === 'support'
        ? { tasks: [], jobs: [], meetings: [], trips: [] }
        : {
            tasks: (tasks.data || []).map((t: any) => ({ id: t.id, title: t.text, status: t.status, at: t.created_at })),
            jobs: (jobs.data || []).map((j: any) => ({ id: j.id, title: j.name, at: j.created_at })),
            meetings: (meetings.data || []).map((m: any) => ({ id: m.id, title: m.text, status: m.status, at: m.created_at })),
            trips: (trips.data || []).map((tr: any) => ({ id: tr.id, title: tr.name, at: tr.created_at })),
          },
      generatedAt: new Date().toISOString(),
    });
  } catch (error) {
    await logError('server', 'admin:users:data', error, { userId }, access.userId);
    return NextResponse.json({ error: 'Could not load this user\u2019s data.' }, { status: 500 });
  }
}
