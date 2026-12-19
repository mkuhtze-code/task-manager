/**
 * Server read for Waiting. It loads recorded waits, real team work, real
 * inbound messages, real meetings and the open task ledger, then sends them
 * through the shared buildWaitingOn path. The same live result feeds the
 * Waiting screen, the API, Today and MCP. Auto-closures from real evidence are
 * recorded on the wait row so a closed wait stays closed.
 */

import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { buildWaitingOn, calendarDaysBetween, WAIT_KINDS } from '@/lib/intelligence/waitingOn';
import { buildWhatNext } from '@/lib/intelligence/dayIntelligence';
import { jobNextTask } from '@/lib/jobUtils';
import type { Task } from '@/lib/taskTypes';
import type {
  AssignmentEvidence,
  EmailReplyEvidence,
  FollowUpKind,
  InferredAssignment,
  InferredOffer,
  MeetingEvidence,
  OfferEvidence,
  WaitClosureReason,
  WaitDurationSample,
  WaitKind,
  WaitingEvidence,
  WaitingOnResult,
  WaitingRecord,
  WaitSourceType,
} from '@/lib/intelligence/waitingOn';

export function localDateInZone(value: Date | string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(value));
  const fields = Object.fromEntries(
    parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]),
  );
  return `${fields.year}-${fields.month}-${fields.day}`;
}

function asKind(value: unknown): WaitKind {
  return value === 'quote' || value === 'email' || value === 'team_task' || value === 'meeting_ask'
    ? value
    : 'other';
}

function asFollowUpKind(value: unknown): FollowUpKind | null {
  return value === 'task' || value === 'email' || value === 'message' ? value : null;
}

function asSourceType(value: unknown): WaitSourceType | null {
  return value === 'job' || value === 'task' || value === 'meeting' || value === 'offer'
    || value === 'assignment' || value === 'other' ? value : null;
}

function asClosureReason(value: unknown): WaitClosureReason | null {
  const allowed: WaitClosureReason[] = [
    'owner_closed', 'reply_email', 'team_task_accepted', 'team_task_declined',
    'team_task_cancelled', 'team_task_completed', 'handover_completed',
    'handover_cancelled', 'quote_accepted', 'quote_declined', 'meeting_completed',
  ];
  return typeof value === 'string' && allowed.includes(value as WaitClosureReason)
    ? value as WaitClosureReason
    : null;
}

function asOutcome(value: unknown): 'accepted' | 'declined' | null {
  return value === 'accepted' || value === 'declined' ? value : null;
}

function mapRecord(row: Record<string, any>): WaitingRecord {
  return {
    id: String(row.id),
    title: typeof row.title === 'string' ? row.title : 'Wait',
    kind: asKind(row.kind),
    waitingOn: typeof row.waiting_on === 'string' ? row.waiting_on : 'someone',
    sinceDate: typeof row.since_date === 'string' ? row.since_date.slice(0, 10) : null,
    followUpOn: typeof row.follow_up_on === 'string' ? row.follow_up_on.slice(0, 10) : null,
    followUpDefault: asFollowUpKind(row.follow_up_default),
    note: typeof row.note === 'string' ? row.note : null,
    sourceType: asSourceType(row.source_type),
    sourceId: typeof row.source_id === 'string' ? row.source_id : null,
    followUpTaskId: typeof row.follow_up_task_id === 'string' ? row.follow_up_task_id : null,
    resolvedAt: typeof row.resolved_at === 'string' ? row.resolved_at : null,
    createdAt: typeof row.created_at === 'string' ? row.created_at : new Date(0).toISOString(),
    closedAt: typeof row.closed_at === 'string' ? row.closed_at : null,
    closedReason: asClosureReason(row.closed_reason),
    closedEvidence: row.closed_evidence ?? null,
    outcome: asOutcome(row.outcome),
    outcomeAt: typeof row.outcome_at === 'string' ? row.outcome_at : null,
  };
}

async function readNames(userIds: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (userIds.length === 0) return names;
  await Promise.all([...new Set(userIds)].map(async (userId) => {
    try {
      const adminAuth = (supabaseAdmin as any).auth?.admin;
      if (!adminAuth?.getUserById) {
        names.set(userId, 'Team member');
        return;
      }
      const { data, error } = await adminAuth.getUserById(userId);
      if (error || !data.user) {
        names.set(userId, 'Team member');
        return;
      }
      const metadata = data.user.user_metadata as Record<string, unknown> | null;
      const rawName =
        typeof metadata?.full_name === 'string'
          ? metadata.full_name
          : typeof metadata?.name === 'string'
            ? metadata.name
            : null;
      names.set(userId, rawName?.trim() || data.user.email || 'Team member');
    } catch {
      names.set(userId, 'Team member');
    }
  }));
  return names;
}

const WAIT_COLUMNS = 'id,title,kind,waiting_on,since_date,follow_up_on,follow_up_default,note,source_type,source_id,follow_up_task_id,resolved_at,created_at,closed_at,closed_reason,closed_evidence,outcome,outcome_at';

function localWallDate(day: string, hour: number, minute = 0): Date {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date, hour, minute, 0, 0);
}

export async function loadWaitingOn(
  userId: string,
  input: { today: string; timeZone: string },
): Promise<WaitingOnResult> {
  const { today, timeZone } = input;

  const [waitResult, offerResult, assignmentResult, replyResult, openTaskResult, overrideResult] = await Promise.all([
    supabaseAdmin
      .from('waiting_items')
      .select(WAIT_COLUMNS)
      .eq('user_id', userId)
      .order('updated_at', { ascending: false })
      .limit(200),
    supabaseAdmin
      .from('task_offers')
      .select('id,title,status,target_user_id,resulting_task_id,job_id,created_at,resolved_at')
      .eq('created_by', userId)
      .order('created_at', { ascending: false })
      .limit(100),
    supabaseAdmin
      .from('team_work_assignments')
      .select('id,kind,source_id,title,target_user_id,status,created_at')
      .eq('created_by', userId)
      .order('created_at', { ascending: false })
      .limit(100),
    supabaseAdmin
      .from('inbound_messages')
      .select('id,from_address,subject,body_text,received_at,status')
      .eq('user_id', userId)
      .order('received_at', { ascending: false })
      .limit(100),
    supabaseAdmin
      .from('tasks')
      .select('id,text,status,source,estimate_mins,logged_mins,started_at,due_today,order_index,created_at,due_date,surface_date,intended_time,location_text,lat,lng,requires_visit,drive_mins_to_next,route_polyline,info,job_id,original_input,time_role,trigger_condition,updated_at')
      .eq('user_id', userId)
      .neq('status', 'done')
      .order('order_index', { ascending: true })
      .limit(500),
    supabaseAdmin
      .from('wait_timing_overrides')
      .select('kind,normal_days')
      .eq('user_id', userId),
  ]);

  if (waitResult.error) throw new Error('Could not read waits: ' + waitResult.error.message);
  const allRecords = ((waitResult.data ?? []) as Record<string, any>[]).map(mapRecord);

  // Evidence reads are optional in a workspace that has no team or email data
  // yet; a failed optional read never invents a close or a wait.
  const offerRows = offerResult.error ? [] : (offerResult.data ?? []) as Record<string, any>[];
  const assignmentRows = assignmentResult.error ? [] : (assignmentResult.data ?? []) as Record<string, any>[];
  const replyRows = replyResult.error ? [] : (replyResult.data ?? []) as Record<string, any>[];
  const openTasks = openTaskResult.error ? [] : (openTaskResult.data ?? []) as any[];
  const overrideRows = overrideResult.error ? [] : (overrideResult.data ?? []) as Array<{ kind: string; normal_days: number }>;
  const overrides: Partial<Record<WaitKind, number>> = {};
  for (const row of overrideRows) {
    if (WAIT_KINDS.includes(row.kind as WaitKind) && Number.isFinite(row.normal_days)) {
      overrides[row.kind as WaitKind] = row.normal_days;
    }
  }

  // Real time between opening and closing, measured in the workspace zone.
  const history: WaitDurationSample[] = allRecords.flatMap((record) => {
    const closedAt = record.closedAt ?? record.resolvedAt;
    if (!closedAt) return [];
    const openedDate = record.sinceDate ?? localDateInZone(record.createdAt, timeZone);
    const closedDate = localDateInZone(closedAt, timeZone);
    const days = calendarDaysBetween(openedDate, closedDate);
    return days != null && days >= 0 ? [{ kind: record.kind, days }] : [];
  });

  const acceptedTaskIds = offerRows
    .filter((row) => row.status === 'accepted' && typeof row.resulting_task_id === 'string')
    .map((row) => row.resulting_task_id as string);
  const recordTaskIds = allRecords
    .filter((record) => record.sourceType === 'task' && record.sourceId)
    .map((record) => record.sourceId as string);
  const evidenceTaskIds = [...new Set([...acceptedTaskIds, ...recordTaskIds])];
  const taskRows = new Map<string, { id: string; status: string; completed_at: string | null; job_id: string | null }>();
  if (evidenceTaskIds.length > 0) {
    const { data } = await supabaseAdmin
      .from('tasks')
      .select('id,status,completed_at,job_id')
      .in('id', evidenceTaskIds);
    for (const row of (data ?? []) as Array<{ id: string; status: string; completed_at: string | null; job_id: string | null }>) {
      taskRows.set(row.id, row);
    }
  }

  const assignmentIds = assignmentRows.map((row) => String(row.id));
  const doneByAssignment = new Map<string, string>();
  if (assignmentIds.length > 0) {
    const { data } = await supabaseAdmin
      .from('team_work_reports')
      .select('assignment_id,created_at,status')
      .in('assignment_id', assignmentIds)
      .eq('status', 'done');
    for (const row of (data ?? []) as Array<{ assignment_id: string; created_at: string }>) {
      const current = doneByAssignment.get(row.assignment_id);
      if (!current || String(row.created_at) < current) doneByAssignment.set(String(row.assignment_id), String(row.created_at));
    }
  }

  const meetingIds = [
    ...allRecords
      .filter((record) => record.sourceType === 'meeting' && record.sourceId)
      .map((record) => record.sourceId as string),
    ...assignmentRows
      .filter((row) => row.kind === 'meeting' && typeof row.source_id === 'string')
      .map((row) => String(row.source_id)),
  ];
  const meetingById = new Map<string, MeetingEvidence>();
  if (meetingIds.length > 0) {
    const { data } = await supabaseAdmin
      .from('meetings')
      .select('id,text,status,job_id,start_time,updated_at')
      .eq('user_id', userId)
      .in('id', [...new Set(meetingIds)]);
    for (const row of (data ?? []) as Array<Record<string, any>>) {
      meetingById.set(String(row.id), {
        id: String(row.id),
        text: String(row.text ?? ''),
        status: row.status ?? null,
        jobId: typeof row.job_id === 'string' ? row.job_id : null,
        completedAt: row.status === 'completed' && typeof row.updated_at === 'string'
          ? row.updated_at
          : null,
      });
    }
  }

  const targetIds = [
    ...offerRows.map((row) => String(row.target_user_id)),
    ...assignmentRows.map((row) => String(row.target_user_id)),
  ].filter(Boolean);
  const names = await readNames(targetIds);
  const nameOf = (id: string) => names.get(id) ?? 'Team member';

  const offerEvents: OfferEvidence[] = offerRows
    .filter((row) => typeof row.target_user_id === 'string' && row.target_user_id !== userId)
    .map((row) => {
      const task = typeof row.resulting_task_id === 'string' ? taskRows.get(row.resulting_task_id) : undefined;
      return {
        id: String(row.id),
        title: typeof row.title === 'string' && row.title.trim() ? row.title.trim() : 'Team task',
        waitingOn: nameOf(String(row.target_user_id)),
        status: row.status === 'accepted' || row.status === 'declined' || row.status === 'cancelled'
          ? row.status
          : 'pending',
        createdAt: typeof row.created_at === 'string' ? row.created_at : null,
        resolvedAt: typeof row.resolved_at === 'string' ? row.resolved_at : null,
        jobId: typeof row.job_id === 'string' ? row.job_id : null,
        resultingTaskId: typeof row.resulting_task_id === 'string' ? row.resulting_task_id : null,
        taskStatus: task?.status ?? null,
        taskCompletedAt: task?.completed_at ?? null,
      };
    });

  const assignmentEvents: AssignmentEvidence[] = assignmentRows
    .filter((row) => typeof row.target_user_id === 'string' && row.target_user_id !== userId)
    .map((row) => {
      const kind = row.kind === 'meeting' ? 'meeting' : 'job';
      const linkedMeeting = kind === 'meeting' ? meetingById.get(String(row.source_id)) : undefined;
      return {
        id: String(row.id),
        kind,
        title: typeof row.title === 'string' && row.title.trim() ? row.title.trim() : 'Team work',
        waitingOn: nameOf(String(row.target_user_id)),
        status: row.status === 'cancelled' ? 'cancelled' : 'open',
        createdAt: typeof row.created_at === 'string' ? row.created_at : null,
        doneAt: doneByAssignment.get(String(row.id)) ?? null,
        cancelledAt: null,
        jobId: kind === 'job' ? String(row.source_id) : linkedMeeting?.jobId ?? null,
      };
    });

  const replies: EmailReplyEvidence[] = replyRows
    .filter((row) => typeof row.received_at === 'string' && row.status !== 'failed' && typeof row.from_address === 'string')
    .map((row) => ({
      id: String(row.id),
      fromAddress: String(row.from_address),
      subject: typeof row.subject === 'string' ? row.subject : null,
      body: typeof row.body_text === 'string' ? row.body_text : null,
      receivedAt: String(row.received_at),
      receivedDate: localDateInZone(String(row.received_at), timeZone),
    }));

  // Real open work per Job, and the next real step on Today from the shared
  // what-next engine. No step is shown unless it exists.
  const tasksByJob = new Map<string, Task[]>();
  for (const task of openTasks) {
    if (!task.job_id) continue;
    const list = tasksByJob.get(task.job_id) ?? [];
    list.push(task as Task);
    tasksByJob.set(task.job_id, list);
  }
  const nextTaskByJob: Record<string, string | null> = {};
  for (const [jobId, jobTasks] of tasksByJob) {
    nextTaskByJob[jobId] = jobNextTask(jobTasks, today)?.text ?? null;
  }
  let nextOnToday: string | null = null;
  if (openTasks.length > 0) {
    const suggestion = buildWhatNext({
      tasks: openTasks,
      now: localWallDate(today, 12),
      workStartMins: 0,
      workEndMins: 1440,
      workDays: [0, 1, 2, 3, 4, 5, 6],
      jobNameById: Object.fromEntries([...tasksByJob.keys()].map((id) => [id, null])),
    });
    nextOnToday = suggestion.hasSuggestion ? suggestion.title : null;
  }

  // Add resolved Job links for recorded waits so a close can show the next
  // task on the same job or thread.
  const records = allRecords.map((record) => {
    let jobId: string | null = null;
    if (record.sourceType === 'job') jobId = record.sourceId;
    else if (record.sourceType === 'task' && record.sourceId) jobId = taskRows.get(record.sourceId)?.job_id ?? null;
    else if (record.sourceType === 'offer' && record.sourceId) {
      const row = offerRows.find((item) => String(item.id) === record.sourceId);
      jobId = typeof row?.job_id === 'string' ? row.job_id : null;
    } else if (record.sourceType === 'assignment' && record.sourceId) {
      const event = assignmentEvents.find((item) => item.id === record.sourceId);
      jobId = event?.jobId ?? null;
    } else if (record.sourceType === 'meeting' && record.sourceId) {
      jobId = meetingById.get(record.sourceId)?.jobId ?? null;
    }
    return { ...record, jobId };
  });

  const openOfferRows = offerRows.filter((row) => {
    if (typeof row.target_user_id !== 'string' || row.target_user_id === userId) return false;
    if (row.status === 'pending') return true;
    if (row.status === 'accepted') return typeof row.resulting_task_id === 'string';
    return false;
  });
  const openAssignmentRows = assignmentRows.filter((row) =>
    typeof row.target_user_id === 'string'
    && row.target_user_id !== userId
    && row.status === 'open'
    && !doneByAssignment.has(String(row.id)),
  );

  const offers: InferredOffer[] = openOfferRows.map((row) => ({
    id: String(row.id),
    title: typeof row.title === 'string' && row.title.trim() ? row.title.trim() : 'Team task',
    waitingOn: nameOf(String(row.target_user_id)),
    sinceDate: localDateInZone(String(row.created_at), timeZone),
    offerState: row.status === 'pending' ? 'pending' : 'accepted',
    jobId: typeof row.job_id === 'string' ? row.job_id : null,
  }));

  const assignments: InferredAssignment[] = openAssignmentRows.map((row) => {
    const kind = row.kind === 'meeting' ? 'meeting' : 'job';
    return {
      id: String(row.id),
      kind,
      title: typeof row.title === 'string' && row.title.trim() ? row.title.trim() : 'Team work',
      waitingOn: nameOf(String(row.target_user_id)),
      sinceDate: localDateInZone(String(row.created_at), timeZone),
      jobId: kind === 'job' ? String(row.source_id) : meetingById.get(String(row.source_id))?.jobId ?? null,
    };
  });

  const evidence: WaitingEvidence = {
    replies,
    offers: offerEvents,
    assignments: assignmentEvents,
    meetings: [...meetingById.values()],
    nextTaskByJob,
    nextOnToday,
  };

  const result = buildWaitingOn({
    today,
    records,
    offers,
    assignments,
    evidence,
    timing: { history, overrides },
  });

  // Persist new evidence closures for recorded waits. The update only touches
  // rows that are still open, so a closed wait can never reopen.
  const openIds = new Set(records.filter((record) => !record.closedAt && !record.resolvedAt).map((record) => record.id));
  const toPersist = result.closed.filter((item) => item.recorded && openIds.has(item.id));
  await Promise.all(toPersist.map(async (item) => {
    const { error } = await supabaseAdmin
      .from('waiting_items')
      .update({
        closed_at: item.closedAt,
        closed_reason: item.closedReason,
        closed_evidence: { reason: item.closedReason, closed_at: item.closedAt },
        updated_at: new Date().toISOString(),
      })
      .eq('id', item.id)
      .eq('user_id', userId)
      .is('closed_at', null)
      .is('resolved_at', null);
    if (error) {
      console.error('[waiting] could not record closure', item.id, error.message);
    }
  }));

  return result;
}
