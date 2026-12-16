import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { verifyUser } from '@/lib/verifyUser';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import {
  buildNextTaskCommitments,
  buildNextWorkProjection,
  type NextTaskRulePreference,
} from '@/lib/nextTaskRules';
import type { Task } from '@/lib/taskTypes';

export const runtime = 'nodejs';

type NextWorkSnapshot = {
  taskId: string;
  title: string;
  windowLabel: string;
  why: string[];
  unknownEstimate: boolean;
  unknownTravel: boolean;
} | null;

type NextWorkChange = {
  date: string;
  role: 'source' | 'destination';
  before: NextWorkSnapshot;
  after: NextWorkSnapshot;
};

type PreviewTaskRow = {
  id: string;
  text: string;
  status: string | null;
  estimate_mins: number | null;
  logged_mins: number | null;
  surface_date: string | null;
  due_date: string | null;
  due_today: boolean | null;
  intended_time: string | null;
  time_role: string | null;
  order_index: number | null;
  requires_visit: boolean | null;
  drive_mins_to_next: number | null;
  location_text: string | null;
};

function validDate(value: unknown): value is string | null {
  if (value === null) return true;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function clockMins(value: unknown, fallback: number): number {
  if (typeof value !== 'string') return fallback;
  const match = /^(\d{1,2}):(\d{2})/.exec(value.trim());
  if (!match) return fallback;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return fallback;
  return hours * 60 + minutes;
}

function datePart(value: string | null | undefined): string | null {
  if (!value) return null;
  const text = String(value);
  return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : null;
}

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function previewTaskAsTask(row: PreviewTaskRow): Task {
  const status: Task['status'] =
    row.status === 'active' || row.status === 'done' ? row.status : 'pending';
  return {
    id: row.id,
    text: row.text,
    status,
    source: 'planned',
    estimate_mins: Math.max(0, row.estimate_mins ?? 0),
    logged_mins: Math.max(0, row.logged_mins ?? 0),
    started_at: null,
    due_today: Boolean(row.due_today),
    order_index: row.order_index ?? 0,
    created_at: '',
    due_date: row.due_date ?? null,
    surface_date: row.surface_date ?? null,
    intended_time: row.intended_time ?? null,
    location_text: row.location_text ?? null,
    lat: null,
    lng: null,
    requires_visit: row.requires_visit ?? null,
    drive_mins_to_next: Math.max(0, row.drive_mins_to_next ?? 0),
    route_polyline: null,
    info: '',
    job_id: null,
    original_input: null,
    time_role: (row.time_role ?? null) as Task['time_role'],
  };
}

export async function POST(request: Request) {
  const machineAuth = await authenticateClaudeRequest(request, 'jobs:read');
  const auth = machineAuth.ok ? { ok: true as const, userId: machineAuth.userId } : await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return NextResponse.json({ error: 'A preview request is required.' }, { status: 400 });
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  const change = body.change;
  if (Object.keys(body).some((key) => key !== 'change') || !change || typeof change !== 'object' || Array.isArray(change)) {
    return NextResponse.json({ error: 'A date-only Job change is required.' }, { status: 400 });
  }
  const proposal = change as Record<string, unknown>;
  if (Object.keys(proposal).some((key) => !['jobId','scheduledDate'].includes(key)) ||
      typeof proposal.jobId !== 'string' || !/^[0-9a-f-]{36}$/i.test(proposal.jobId) ||
      !validDate(proposal.scheduledDate)) {
    return NextResponse.json({ error: 'A valid jobId and scheduledDate (YYYY-MM-DD or null) are required.' }, { status: 400 });
  }
  const { data: job, error } = await supabaseAdmin.from('jobs')
    .select('id,name,scheduled_date,location_text').eq('id', proposal.jobId).eq('user_id', auth.userId).maybeSingle();
  if (error) return NextResponse.json({ error: 'Could not read the Job.' }, { status: 503 });
  if (!job) return NextResponse.json({ error: 'The Job does not belong to this workspace.' }, { status: 404 });
  const fromDate = job.scheduled_date ?? null;
  const toDate = proposal.scheduledDate;
  if (fromDate === toDate) {
    return NextResponse.json({ impacts: [], dateOnlyChanges: [], baselineStatusCounts: {}, projectedStatusCounts: {}, sequence: [], authority: 'preview_only', persistedRecordsChanged: false });
  }
  const dates = [fromDate, toDate].filter((value): value is string => typeof value === 'string');
  const sortedDates = [...dates].sort();
  const { data: related, error: relatedError } = dates.length
    ? await supabaseAdmin.from('jobs').select('id,name,scheduled_date,location_text').eq('user_id', auth.userId).in('scheduled_date', dates)
    : { data: [], error: null };
  if (relatedError) return NextResponse.json({ error: 'Could not read date-only Job context.' }, { status: 503 });

  const contextFor = (date: string | null) => date ? (related ?? [])
    .filter((item) => item.scheduled_date === date && item.id !== job.id)
    .map((item) => ({ id: item.id, name: item.name, location: item.location_text ?? null, scheduledDate: date })) : [];

  // Next-work preview for source and destination dates. This is read-only and
  // uses the same ranking facts as Today and Calendar. A date-only Job anchor
  // does not move open tasks, so before and after keep the same next task.
  const nextWorkChanges: NextWorkChange[] = [];
  if (dates.length > 0) {
    const minDate = sortedDates[0];
    const maxDate = sortedDates[sortedDates.length - 1];
    const rangeStart = new Date(new Date(`${minDate}T00:00:00.000Z`).getTime() - 86_400_000).toISOString();
    const rangeEnd = new Date(new Date(`${maxDate}T00:00:00.000Z`).getTime() + 2 * 86_400_000).toISOString();
    const [settingsResult, rulesResult, tasksResult, meetingsResult, eventsResult] = await Promise.all([
      supabaseAdmin.from('user_settings').select('work_start, work_end').eq('user_id', auth.userId).maybeSingle(),
      supabaseAdmin.from('next_task_rules')
        .select('before_task_id, after_task_id, before_label, after_label, evidence_count')
        .eq('user_id', auth.userId),
      supabaseAdmin.from('tasks')
        .select('id, text, status, estimate_mins, logged_mins, surface_date, due_date, due_today, intended_time, time_role, order_index, requires_visit, drive_mins_to_next, location_text')
        .eq('user_id', auth.userId)
        .neq('status', 'done'),
      supabaseAdmin.from('meetings')
        .select('text, start_time, duration_mins, status')
        .eq('user_id', auth.userId)
        .gte('start_time', rangeStart)
        .lt('start_time', rangeEnd),
      supabaseAdmin.from('calendar_events')
        .select('title, start_at, end_at, all_day, status')
        .eq('user_id', auth.userId)
        .neq('status', 'cancelled')
        .lt('start_at', rangeEnd)
        .gt('end_at', rangeStart),
    ]);

    if (!settingsResult.error && !tasksResult.error) {
      const settings = settingsResult.data as { work_start?: string | null; work_end?: string | null } | null;
      const workStartMins = clockMins(settings?.work_start, 8 * 60);
      const workEndMins = clockMins(settings?.work_end, 16 * 60);
      const taskRows = (tasksResult.data ?? []) as PreviewTaskRow[];
      const rules = (rulesResult.error ? [] : rulesResult.data ?? []) as NextTaskRulePreference[];
      const meetingRows = meetingsResult.error ? [] : meetingsResult.data ?? [];
      const eventRows = eventsResult.error ? [] : eventsResult.data ?? [];

      const snapshotFor = (date: string): NextWorkSnapshot => {
        const dayTasks = taskRows
          .filter((row) => (datePart(row.surface_date) ?? datePart(row.due_date) ?? null) === date)
          .map(previewTaskAsTask);
        if (dayTasks.length === 0) return null;
        const commitments = buildNextTaskCommitments([
          ...eventRows.map((row: any) => ({
            title: row.title,
            start_at: row.start_at,
            end_at: row.end_at,
            all_day: row.all_day,
          })),
          ...meetingRows.map((row: any) => ({
            title: row.text,
            start_time: row.start_time,
            duration_mins: row.duration_mins,
          })),
        ]).filter((commitment) => localDateKey(commitment.start) === date);
        const anchor = new Date(`${date}T00:00:00`);
        anchor.setMinutes(workStartMins);
        const ranking = buildNextWorkProjection({
          tasks: dayTasks,
          commitments,
          rules,
          now: anchor,
          workStartMins,
          workEndMins,
        });
        const nextId = ranking.nextTaskId;
        if (!nextId) return null;
        const nextTask = dayTasks.find((task) => task.id === nextId);
        const evidence = ranking.evidenceById[nextId];
        if (!nextTask || !evidence) return null;
        return {
          taskId: nextId,
          title: nextTask.text,
          windowLabel: evidence.windowLabel,
          why: evidence.why,
          unknownEstimate: evidence.unknownEstimate,
          unknownTravel: evidence.unknownTravel,
        };
      };

      for (const date of dates) {
        const snapshot = snapshotFor(date);
        nextWorkChanges.push({
          date,
          role: date === fromDate ? 'source' : 'destination',
          before: snapshot,
          after: snapshot,
        });
      }
    }
  }

  return NextResponse.json({
    impacts: [],
    dateOnlyChanges: [{
      jobId: job.id, title: job.name, fromDate, toDate,
      sourceDayJobs: contextFor(fromDate),
      destinationDayJobs: contextFor(toDate),
      nextWorkChanges,
      note: 'This is a date-only Job anchor. It does not create a timed commitment or reserve a clock window. Open tasks stay on their dates.',
    }],
    baselineStatusCounts: { clear: 0, tight: 0, conflict: 0, unverifiable: 0 },
    projectedStatusCounts: { clear: 0, tight: 0, conflict: 0, unverifiable: 0 },
    sequence: [],
    authority: 'preview_only',
    persistedRecordsChanged: false,
  }, { headers: { 'Cache-Control': 'private, no-store' } });
}
