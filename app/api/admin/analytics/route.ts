import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { requireAdmin } from '@/lib/admin/requireAdmin';
import { writeAdminAudit } from '@/lib/admin/audit';
import { NOT_INTERNAL_MARKER_FILTER } from '@/lib/admin/errorMarkers';
import { logError } from '@/lib/logError';

const DAY_MS = 24 * 60 * 60 * 1000;

function dayKey(iso: string): string {
  return iso.slice(0, 10);
}

/** Usage analytics: counts and daily series for signups, active users, captures, tasks, meetings and retention. */
export async function GET(req: NextRequest) {
  const access = await requireAdmin(req);
  if (!access.ok) return access.response;

  const rangeParam = Number(req.nextUrl.searchParams.get('range'));
  const range = rangeParam === 7 || rangeParam === 90 ? rangeParam : 30;

  try {
    const now = new Date();
    const startMs = now.getTime() - range * DAY_MS;
    const startIso = new Date(startMs).toISOString();
    const sevenDaysAgo = new Date(now.getTime() - 7 * DAY_MS).toISOString();
    const thirtyDaysAgo = new Date(now.getTime() - 30 * DAY_MS).toISOString();

    const [authRes, settingsRes, tasksRes, tasks30Res, jobs30Res, meetingsRes, trips30Res, feedbackRes, repliesRes, errorsRes] =
      await Promise.all([
        supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 }),
        supabaseAdmin.from('user_settings').select('account_tier, onboarded'),
        supabaseAdmin
          .from('tasks')
          .select('user_id, created_at, completed_at, capture_request_id')
          .or(`created_at.gte.${startIso},completed_at.gte.${startIso}`)
          .limit(5000),
        supabaseAdmin.from('tasks').select('id, user_id, created_at, completed_at').gte('created_at', thirtyDaysAgo).limit(5000),
        supabaseAdmin.from('jobs').select('id, user_id').gte('created_at', thirtyDaysAgo).limit(5000),
        supabaseAdmin.from('meetings').select('id, user_id, created_at').gte('created_at', startIso).limit(5000),
        supabaseAdmin.from('trips').select('id, user_id').gte('created_at', thirtyDaysAgo).limit(2000),
        supabaseAdmin.from('feedback').select('id'),
        supabaseAdmin.from('feedback_replies').select('feedback_id').eq('author_type', 'admin'),
        supabaseAdmin
          .from('error_logs')
          .select('id, resolved, created_at')
          .or(NOT_INTERNAL_MARKER_FILTER)
          .gte('created_at', thirtyDaysAgo)
          .limit(200),
      ]);

    const days: string[] = [];
    for (let i = range - 1; i >= 0; i--) {
      days.push(new Date(now.getTime() - i * DAY_MS).toISOString().slice(0, 10));
    }
    const empty = () => Object.fromEntries(days.map((d) => [d, 0])) as Record<string, number>;

    const signups = empty();
    const authUsers = authRes.data?.users || [];
    for (const u of authUsers) {
      if (!u.created_at) continue;
      const d = dayKey(u.created_at);
      if (d in signups) signups[d]++;
    }

    const taskRows = (tasksRes.data || []) as any[];
    const activeUsersByDay = empty();
    const capturesByDay = empty();
    const completedByDay = empty();
    const userDays = new Map<string, Set<string>>();

    for (const t of taskRows) {
      const uid = t.user_id as string;
      const stamp = t.created_at ? dayKey(t.created_at) : null;
      if (stamp && stamp in activeUsersByDay) {
        const key = `${uid}|${stamp}`;
        if (!(activeUsersByDay as any)[`__seen_${key}`]) {
          (activeUsersByDay as any)[`__seen_${key}`] = 1;
          activeUsersByDay[stamp]++;
        }
        if (!userDays.has(uid)) userDays.set(uid, new Set());
        userDays.get(uid)!.add(stamp);
      }
      if (t.created_at && t.capture_request_id) {
        const d = dayKey(t.created_at);
        if (d in capturesByDay) capturesByDay[d]++;
      }
      if (t.completed_at) {
        const d = dayKey(t.completed_at);
        if (d in completedByDay) completedByDay[d]++;
      }
    }
    for (const d of Object.keys(activeUsersByDay)) if (d.startsWith('__seen_')) delete activeUsersByDay[d];

    const meetingsByDay = empty();
    for (const m of (meetingsRes.data || []) as any[]) {
      if (!m.created_at) continue;
      const d = dayKey(m.created_at);
      if (d in meetingsByDay) meetingsByDay[d]++;
    }

    const activeUserIds = new Set<string>();
    for (const t of taskRows) {
      if (t.user_id && ((t.created_at && t.created_at >= sevenDaysAgo) || (t.completed_at && t.completed_at >= sevenDaysAgo))) {
        activeUserIds.add(t.user_id);
      }
    }

    const signedUpInRange = authUsers.filter((u: any) => u.created_at && u.created_at >= startIso).length;
    const activeInRange = userDays.size;
    const returningUsers = [...userDays.values()].filter((set) => set.size >= 2).length;
    const retentionRate = activeInRange > 0 ? Math.round((returningUsers / activeInRange) * 100) : 0;

    const withActivity = new Set<string>();
    const last7 = new Set<string>();
    for (const t of taskRows) {
      if (!t.user_id || !t.created_at) continue;
      if (t.created_at >= thirtyDaysAgo) withActivity.add(t.user_id);
      if (t.created_at >= sevenDaysAgo) last7.add(t.user_id);
    }
    const last30 = new Set<string>(withActivity);
    const retention30Rate = last30.size > 0 ? Math.round(([...last7].filter((u) => last30.has(u)).length / last30.size) * 100) : 0;

    const toSeries = (map: Record<string, number>) => days.map((date) => ({ date, value: map[date] || 0 }));

    const tierCounts = { trusted_tester: 0, free: 0, premium: 0 };
    let notOnboarded = 0;
    for (const r of settingsRes.data || []) {
      const t = (r as any).account_tier;
      if (t in tierCounts) tierCounts[t as keyof typeof tierCounts]++;
      if (!(r as any).onboarded) notOnboarded++;
    }

    const repliedIds = new Set((repliesRes.data || []).map((r: any) => r.feedback_id));
    const totalFeedback = (feedbackRes.data || []).length;
    const repliedFeedback = (feedbackRes.data || []).filter((f: any) => repliedIds.has(f.id)).length;
    const errorRows = (errorsRes.data || []) as any[];
    const errors24h = errorRows.filter((e) => e.created_at >= new Date(now.getTime() - DAY_MS).toISOString()).length;

    await writeAdminAudit({
      actorId: access.userId,
      action: 'analytics.view',
      metadata: { range },
    });

    return NextResponse.json({
      range,
      generatedAt: now.toISOString(),
      signups: { total: signedUpInRange, series: toSeries(signups) },
      activeUsers: {
        last7: activeUserIds.size,
        inRange: activeInRange,
        series: toSeries(activeUsersByDay),
      },
      captures: { total: Object.values(capturesByDay).reduce((a, b) => a + b, 0), series: toSeries(capturesByDay) },
      tasksCompleted: { total: Object.values(completedByDay).reduce((a, b) => a + b, 0), series: toSeries(completedByDay) },
      meetings: { total: Object.values(meetingsByDay).reduce((a, b) => a + b, 0), series: toSeries(meetingsByDay) },
      retention: {
        returningUsers,
        activeUsers: activeInRange,
        rate: retentionRate,
        rate30: retention30Rate,
        note: 'Returning users are active users with task activity on two or more days. Retention (30d) is the share of users active in the last 30 days who were also active in the last 7.',
      },
      users: {
        total: authUsers.length,
        byTier: tierCounts,
        activeUsersLast7Days: activeUserIds.size,
        notOnboarded,
      },
      feedback: { total: totalFeedback, open: totalFeedback - repliedFeedback, replied: repliedFeedback },
      errors: { last24h: errors24h, unresolved: errorRows.filter((e) => !e.resolved).length },
    });
  } catch (error) {
    await logError('server', 'admin:analytics', error, { range }, access.userId);
    return NextResponse.json({ error: 'Could not load analytics.' }, { status: 500 });
  }
}
