import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { verifyClaudeApiKey, auditClaudeApi } from '@/lib/claude/apiAuth';
import { buildClaudeCapacitySnapshot, zonedDayBounds } from '@/lib/claude/capacitySnapshot';
import { deriveDayObjectSegments, isDayAnchorWorkRow } from '@/lib/today/dayObject';
import { TASK_COLUMNS } from '@/lib/today/constants';
import type { Task, Meeting } from '@/lib/taskTypes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function localDateInTimezone(value: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(value);
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return read('year') + '-' + read('month') + '-' + read('day');
}

function wallClockIso(value: string, timezone: string): string {
  const date = new Date(value);
  const parts = new Intl.DateTimeFormat('en-NZ', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? '00';
  return new Date(Date.UTC(
    Number(read('year')), Number(read('month')) - 1, Number(read('day')),
    Number(read('hour')), Number(read('minute')), Number(read('second')),
  )).toISOString();
}

export async function GET(req: NextRequest) {
  const auth = await verifyClaudeApiKey(req, 'read:day');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { data: settings, error: settingsError } = await supabaseAdmin
    .from('user_settings')
    .select('timezone, work_start, work_end, work_days')
    .eq('user_id', auth.userId)
    .maybeSingle();
  if (settingsError) return NextResponse.json({ error: 'Could not read day settings' }, { status: 503 });
  let timezone = typeof settings?.timezone === 'string' && settings.timezone ? settings.timezone : 'UTC';
  try { new Intl.DateTimeFormat('en-NZ', { timeZone: timezone }); } catch { timezone = 'UTC'; }
  const queryDate = req.nextUrl.searchParams.get('date');
  const date = queryDate || localDateInTimezone(new Date(), timezone);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(new Date(date + 'T12:00:00Z').getTime()) || new Date(date + 'T12:00:00Z').toISOString().slice(0, 10) !== date) {
    return NextResponse.json({ error: 'date must be a valid YYYY-MM-DD calendar date' }, { status: 400 });
  }
  const bounds = zonedDayBounds(date, timezone);

  const [tasksResult, meetingsResult, eventsResult, jobsResult] = await Promise.all([
    supabaseAdmin.from('tasks').select(TASK_COLUMNS).eq('user_id', auth.userId)
      .neq('status', 'done').or('surface_date.is.null,surface_date.lte.' + date)
      .order('order_index', { ascending: true }),
    supabaseAdmin.from('meetings').select('id, text, duration_mins, start_time, source, job_id')
      .eq('user_id', auth.userId)
      .or('start_time.is.null,and(start_time.gte.' + bounds.start + ',start_time.lt.' + bounds.end + ')'),
    supabaseAdmin.from('calendar_events').select('id, title, start_at, end_at, all_day, location, status, source_url')
      .eq('user_id', auth.userId).neq('status', 'cancelled')
      .lt('start_at', bounds.end).gt('end_at', bounds.start),
    supabaseAdmin.from('jobs').select('id, name, client, location_text, lat, lng, created_at')
      .eq('user_id', auth.userId).order('created_at', { ascending: false }),
  ]);
  const failed = [tasksResult, meetingsResult, eventsResult, jobsResult].find((result) => result.error);
  if (failed?.error) {
    console.error('[claude-api] day read failed', failed.error.message);
    return NextResponse.json({ error: 'Could not read the day ledger' }, { status: 503 });
  }

  const tasks = (tasksResult.data ?? []) as unknown as Task[];
  const meetings = (meetingsResult.data ?? []) as unknown as Meeting[];
  const calendarEvents = (eventsResult.data ?? []) as Array<{
    id: string; title: string; start_at: string; end_at: string; all_day: boolean; location: string | null; status: string; source_url: string | null;
  }>;
  const jobs = jobsResult.data ?? [];

  const actualCommitments = [
    ...calendarEvents.map((event) => ({
      id: event.id,
      title: event.title,
      start_at: wallClockIso(event.start_at, timezone),
      end_at: wallClockIso(event.end_at, timezone),
      all_day: event.all_day,
      href: event.source_url ?? undefined,
      kind: 'calendar' as const,
    })),
    ...meetings.filter((meeting) => meeting.source !== 'outlook' && !!meeting.start_time).map((meeting) => {
      const start = new Date(meeting.start_time!);
      const end = new Date(start.getTime() + Math.max(0, meeting.duration_mins || 0) * 60000);
      return {
        id: 'meeting-' + meeting.id,
        title: meeting.text || 'Meeting',
        start_at: wallClockIso(start.toISOString(), timezone),
        end_at: wallClockIso(end.toISOString(), timezone),
        all_day: false,
        href: '/meetings/' + meeting.id,
        kind: 'meeting' as const,
      };
    }),
  ];

  const projectionCommitments = actualCommitments.map((commitment) => ({
    ...commitment,
    start_at: wallClockIso(commitment.start_at, timezone),
    end_at: wallClockIso(commitment.end_at, timezone),
  }));

  const dayRows = tasks.map((task) => ({
    task,
    remainingForThis: Math.max(0, (task.estimate_mins || 0) - (task.logged_mins || 0)),
  }));
  const segments = deriveDayObjectSegments(dayRows, projectionCommitments, 0, undefined, date);
  const segmentById = new Map(segments.map((segment) => [segment.id, segment]));
  const periods = ['morning', 'midday', 'afternoon', 'evening'].map((id) => {
    const segment = segmentById.get(id);
    const overnight = id === 'morning' ? segmentById.get('overnight') : undefined;
    return {
      id,
      label: id[0].toUpperCase() + id.slice(1),
      taskIds: [...(overnight?.rows ?? []), ...(segment?.rows ?? [])].map((row) => row.task.id),
      commitments: [...(overnight?.commitments ?? []), ...(segment?.commitments ?? [])].map((commitment) => {
        const actual = actualCommitments.find((item) => item.id === commitment.id);
        return {
          id: commitment.id,
          title: commitment.title,
          startAt: actual?.start_at ?? null,
          endAt: actual?.end_at ?? null,
          allDay: actual?.all_day ?? false,
          kind: commitment.kind,
        };
      }),
      estimatedMinutes: (overnight?.loadMins ?? 0) + (segment?.loadMins ?? 0),
    };
  });
  const placements = segments.filter((segment) => !['overnight', 'morning', 'midday', 'afternoon', 'evening'].includes(segment.id))
    .map((segment) => ({ id: segment.id, label: segment.label, taskIds: segment.rows.map((row) => row.task.id) }));
  const allDayWork = tasks.filter((task) => !task.day_period && isDayAnchorWorkRow({ task, remainingForThis: Math.max(0, (task.estimate_mins || 0) - (task.logged_mins || 0)) }))
    .map((task) => task.id);

  const jobSummary = jobs.map((job) => {
    const jobTasks = tasks.filter((task) => task.job_id === job.id);
    return {
      id: job.id,
      name: job.name,
      client: job.client,
      location: job.location_text,
      openTaskCount: jobTasks.length,
      recordedEstimateMinutes: jobTasks.reduce((sum, task) => sum + Math.max(0, task.estimate_mins || 0), 0),
    };
  });

  const capacitySnapshot = settings ? buildClaudeCapacitySnapshot({
    date,
    timezone,
    now: new Date(),
    workDays: Array.isArray(settings.work_days) ? settings.work_days : [],
    workStart: settings.work_start || '08:00',
    workEnd: settings.work_end || '16:00',
    tasks,
    meetings,
    calendarEvents,
  }) : null;

  await auditClaudeApi(auth.userId, auth.keyId, 'day.read', { date, taskCount: tasks.length, jobCount: jobs.length });
  return NextResponse.json({
    date,
    timezone,
    periods,
    placements,
    allDayWorkTaskIds: allDayWork,
    openTasks: tasks.map((task) => ({
      id: task.id,
      text: task.text,
      status: task.status,
      estimateMinutes: task.estimate_mins,
      loggedMinutes: task.logged_mins,
      surfaceDate: task.surface_date,
      dueDate: task.due_date,
      intendedTime: task.intended_time,
      dayPeriod: task.day_period ?? null,
      timeRole: task.time_role,
      triggerCondition: task.trigger_condition,
      jobId: task.job_id,
      location: task.location_text,
      origin: task.origin ?? 'ui',
    })),
    meetings: meetings.map((meeting) => ({
      id: meeting.id, title: meeting.text, durationMinutes: meeting.duration_mins,
      startAt: meeting.start_time, source: meeting.source, jobId: meeting.job_id,
    })),
    calendarCommitments: calendarEvents,
    jobs: auth.scopes.includes('read:jobs') ? jobSummary : [],
    jobsScopeIncluded: auth.scopes.includes('read:jobs'),
    capacitySnapshot,
  });
}
