/**
 * Server read for Waiting. It loads recorded waits, real team work, real
 * inbound messages, real meetings and the open task ledger, then sends them
 * through the shared buildWaitingOn path. The same live result feeds the
 * Waiting screen, the API, Today and MCP. Auto-closures from real evidence are
 * recorded on the wait row so a closed wait stays closed.
 */

import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { isDoneTaskStatus } from '@/lib/surfaces/agreement';
import { assertCompleteWorkspaceContext, loadWorkspaceContext, type WorkspaceContext } from '@/lib/context/workspaceContext';
import { buildWaitingOn, calendarDaysBetween, WAIT_KINDS, WAIT_ROUTES, WAIT_WINDOW_SLOTS } from '@/lib/intelligence/waitingOn';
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
  WaitRoute,
  WaitRouteOverride,
  WaitWindowOverride,
  WaitWindowSlot,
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
    askWindowSeenAt: typeof row.ask_window_seen_at === 'string' ? row.ask_window_seen_at : null,
    askWindowConfirmedAt: typeof row.ask_window_confirmed_at === 'string' ? row.ask_window_confirmed_at : null,
  };
}

type ReadIdentity = { name: string; email: string | null };

async function readIdentities(userIds: string[]): Promise<Map<string, ReadIdentity>> {
  const identities = new Map<string, ReadIdentity>();
  if (userIds.length === 0) return identities;
  await Promise.all([...new Set(userIds)].map(async (userId) => {
    try {
      const adminAuth = (supabaseAdmin as any).auth?.admin;
      if (!adminAuth?.getUserById) {
        identities.set(userId, { name: 'Team member', email: null });
        return;
      }
      const { data, error } = await adminAuth.getUserById(userId);
      if (error || !data.user) {
        identities.set(userId, { name: 'Team member', email: null });
        return;
      }
      const metadata = data.user.user_metadata as Record<string, unknown> | null;
      const rawName =
        typeof metadata?.full_name === 'string'
          ? metadata.full_name
          : typeof metadata?.name === 'string'
            ? metadata.name
            : null;
      const email = typeof data.user.email === 'string' ? data.user.email : null;
      identities.set(userId, {
        name: rawName?.trim() || email || 'Team member',
        email,
      });
    } catch {
      identities.set(userId, { name: 'Team member', email: null });
    }
  }));
  return identities;
}

function localWallDate(day: string, hour: number, minute = 0): Date {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date, hour, minute, 0, 0);
}

export async function loadWaitingOn(
  userId: string,
  input: { today: string; timeZone: string; workspaceContext?: WorkspaceContext },
): Promise<WaitingOnResult> {
  const { today, timeZone } = input;
  const workspacePromise = input.workspaceContext
    ? Promise.resolve(input.workspaceContext)
    : loadWorkspaceContext({
        userId,
        scope: 'base',
        day: today,
        timeZone,
        maxTasks: 500,
        maxJobs: 1000,
      });

  const [workspace, overrideResult, personOverrideResult, routeOverrideResult, windowOverrideResult] = await Promise.all([
    workspacePromise,
    supabaseAdmin
      .from('wait_timing_overrides')
      .select('kind,normal_days')
      .eq('user_id', userId),
    supabaseAdmin
      .from('wait_person_timing_overrides')
      .select('person_key,person_name,kind,normal_days')
      .eq('user_id', userId),
    supabaseAdmin
      .from('wait_person_route_overrides')
      .select('person_key,person_name,kind,route')
      .eq('user_id', userId),
    supabaseAdmin
      .from('wait_person_window_overrides')
      .select('person_key,person_name,kind,weekday,slot')
      .eq('user_id', userId),
  ]);

  assertCompleteWorkspaceContext(workspace, ['tasks', 'jobs']);
  const waitingIssue = workspace.issues.find((issue) => issue.domain === 'waiting');
  if (waitingIssue) throw new Error(waitingIssue.message);
  const allRecords = ((workspace.records.waitingItems ?? []) as Record<string, any>[]).map(mapRecord);

  // One canonical offer row per pushed task: repeated push notifications for
  // the same resulting task are duplicates of one real event, not history.
  const rawOfferRows = (workspace.records.taskOffers ?? []) as Record<string, any>[];
  const offerByEventKey = new Map<string, Record<string, any>>();
  for (const row of rawOfferRows) {
    const key = typeof row.resulting_task_id === 'string' && row.resulting_task_id
      ? `task:${row.resulting_task_id}`
      : `offer:${String(row.id)}`;
    const existing = offerByEventKey.get(key);
    if (!existing || String(row.created_at ?? '') < String(existing.created_at ?? '')) {
      offerByEventKey.set(key, row);
    }
  }
  const offerRows = [...offerByEventKey.values()];
  const assignmentRows = (workspace.records.teamAssignments ?? []) as Record<string, any>[];
  const replyRows = (workspace.records.inboundMessages ?? []) as Record<string, any>[];
  // The shared provider is bounded to the same 500 open tasks this loader
  // used before; a caller-supplied day context is sliced to that same budget.
  const openTasks = workspace.records.tasks.slice(0, 500) as any[];
  const overrideRows = overrideResult.error ? [] : (overrideResult.data ?? []) as Array<{ kind: string; normal_days: number }>;
  const overrides: Partial<Record<WaitKind, number>> = {};
  for (const row of overrideRows) {
    if (WAIT_KINDS.includes(row.kind as WaitKind) && Number.isFinite(row.normal_days)) {
      overrides[row.kind as WaitKind] = row.normal_days;
    }
  }
  const personOverrideRows = personOverrideResult.error
    ? []
    : (personOverrideResult.data ?? []) as Array<{ person_key: string; person_name: string; kind: string; normal_days: number }>;
  const personOverrides = personOverrideRows
    .filter((row) => typeof row.person_key === 'string' && row.person_key.trim()
      && WAIT_KINDS.includes(row.kind as WaitKind) && Number.isFinite(row.normal_days))
    .map((row) => ({
      key: row.person_key.trim(),
      name: typeof row.person_name === 'string' ? row.person_name.trim() : null,
      kind: row.kind as WaitKind,
      normalDays: row.normal_days,
    }));
  const routeOverrideRows = routeOverrideResult.error
    ? []
    : (routeOverrideResult.data ?? []) as Array<{ person_key: string; person_name: string; kind: string; route: string }>;
  const personRouteOverrides: WaitRouteOverride[] = routeOverrideRows
    .filter((row) => typeof row.person_key === 'string' && row.person_key.trim()
      && WAIT_KINDS.includes(row.kind as WaitKind) && WAIT_ROUTES.includes(row.route as WaitRoute))
    .map((row) => ({
      key: row.person_key.trim(),
      name: typeof row.person_name === 'string' ? row.person_name.trim() : null,
      kind: row.kind as WaitKind,
      route: row.route as WaitRouteOverride['route'],
    }));
  const windowOverrideRows = windowOverrideResult.error
    ? []
    : (windowOverrideResult.data ?? []) as Array<{ person_key: string; person_name: string; kind: string; weekday: number | null; slot: string }>;
  const personWindowOverrides: WaitWindowOverride[] = windowOverrideRows
    .filter((row) => typeof row.person_key === 'string' && row.person_key.trim()
      && WAIT_KINDS.includes(row.kind as WaitKind) && WAIT_WINDOW_SLOTS.includes(row.slot as WaitWindowSlot)
      && (row.weekday == null || (Number.isInteger(row.weekday) && row.weekday >= 0 && row.weekday <= 6)))
    .map((row) => ({
      key: row.person_key.trim(),
      name: typeof row.person_name === 'string' ? row.person_name.trim() : null,
      kind: row.kind as WaitKind,
      weekday: row.weekday == null ? null : Number(row.weekday),
      slot: row.slot as WaitWindowSlot,
    }));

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
  // A wait linked to a done task is not open. A done record never shows
  // waiting on Today or in the day read.
  const openRecords = allRecords.filter((record) => {
    if (record.sourceType !== 'task' || !record.sourceId) return true;
    return !isDoneTaskStatus(taskRows.get(record.sourceId)?.status);
  });
  const blockedTaskIds = [...new Set(openRecords
    .filter((record) => !record.closedAt && !record.resolvedAt && record.sourceType === 'task' && !!record.sourceId)
    .map((record) => record.sourceId as string))];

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
    ...openRecords
      .filter((record) => record.sourceType === 'meeting' && record.sourceId)
      .map((record) => record.sourceId as string),
    ...assignmentRows
      .filter((row) => row.kind === 'meeting' && typeof row.source_id === 'string')
      .map((row) => String(row.source_id)),
  ];
  const meetingById = new Map<string, MeetingEvidence>();
  const uniqueMeetingIds = [...new Set(meetingIds)];
  if (uniqueMeetingIds.length > 0) {
    const { data } = await supabaseAdmin
      .from('meetings')
      .select('id,text,status,job_id,start_time,updated_at')
      .eq('user_id', userId)
      .in('id', uniqueMeetingIds);
    for (const row of (data ?? []) as Array<Record<string, any>>) {
      meetingById.set(String(row.id), {
        id: String(row.id),
        text: String(row.text ?? ''),
        status: row.status ?? null,
        jobId: typeof row.job_id === 'string' ? row.job_id : null,
        completedAt: row.status === 'completed' && typeof row.updated_at === 'string'
          ? row.updated_at
          : null,
        participants: [],
      });
    }
    const { data: attendeeRows } = await supabaseAdmin
      .from('meeting_participants')
      .select('meeting_id,name')
      .eq('user_id', userId)
      .in('meeting_id', uniqueMeetingIds);
    for (const row of (attendeeRows ?? []) as Array<{ meeting_id: string; name: string | null }>) {
      const meeting = meetingById.get(String(row.meeting_id));
      const name = typeof row.name === 'string' ? row.name.trim() : '';
      if (meeting && name) meeting.participants = [...(meeting.participants ?? []), name];
    }
  }

  // Job clients come from the stored Job row. No extra owner input is asked.
  const jobClientById = new Map<string, string>();
  const jobIds = new Set<string>();
  for (const record of openRecords) {
    if (record.sourceType === 'job' && record.sourceId) jobIds.add(record.sourceId);
    else if (record.sourceType === 'task' && record.sourceId) {
      const jobId = taskRows.get(record.sourceId)?.job_id;
      if (jobId) jobIds.add(jobId);
    }
  }
  for (const row of offerRows) if (typeof row.job_id === 'string') jobIds.add(row.job_id);
  for (const row of assignmentRows) if (row.kind === 'job' && typeof row.source_id === 'string') jobIds.add(row.source_id);
  for (const meeting of meetingById.values()) if (meeting.jobId) jobIds.add(meeting.jobId);
  if (jobIds.size > 0) {
    for (const row of workspace.records.jobs as Array<{ id: string; client: string | null }>) {
      if (jobIds.has(String(row.id)) && typeof row.client === 'string' && row.client.trim()) {
        jobClientById.set(String(row.id), row.client.trim());
      }
    }
  }

  const targetIds = [
    ...offerRows.map((row) => String(row.target_user_id)),
    ...assignmentRows.map((row) => String(row.target_user_id)),
  ].filter(Boolean);
  const identities = await readIdentities([...targetIds, userId]);
  const nameOf = (id: string) => identities.get(id)?.name ?? 'Team member';
  const ownerIdentity = identities.get(userId);
  const normalizePersonKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
  const personFromName = (raw: string | null | undefined) => {
    const name = typeof raw === 'string' ? raw.trim() : '';
    const key = normalizePersonKey(name);
    return key ? { key: `name:${key}`, name } : null;
  };
  const personFromUser = (targetUserId: string) => ({
    key: `user:${targetUserId}`,
    name: nameOf(targetUserId),
  });

  const offerEvents: OfferEvidence[] = offerRows
    .filter((row) => typeof row.target_user_id === 'string' && row.target_user_id !== userId)
    .map((row) => {
      const task = typeof row.resulting_task_id === 'string' ? taskRows.get(row.resulting_task_id) : undefined;
      return {
        id: String(row.id),
        title: typeof row.title === 'string' && row.title.trim() ? row.title.trim() : 'Team task',
        waitingOn: nameOf(String(row.target_user_id)),
        person: personFromUser(String(row.target_user_id)),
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
        person: personFromUser(String(row.target_user_id)),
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
  const actionableTasks = openTasks.filter((task) => !blockedTaskIds.includes(task.id));
  for (const task of actionableTasks) {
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
  if (actionableTasks.length > 0) {
    const suggestion = buildWhatNext({
      tasks: actionableTasks,
      blockedTaskIds,
      now: localWallDate(today, 12),
      workStartMins: 0,
      workEndMins: 1440,
      workDays: [0, 1, 2, 3, 4, 5, 6],
      jobNameById: Object.fromEntries([...tasksByJob.keys()].map((id) => [id, null])),
    });
    nextOnToday = suggestion.hasSuggestion ? suggestion.title : null;
  }

  // Resolve who each recorded wait is with from its stored Job client, team
  // target or meeting attendee. No extra owner input is asked.
  const resolveRecordPerson = (record: WaitingRecord, jobId: string | null) => {
    if (record.sourceType === 'offer' && record.sourceId) {
      const row = offerRows.find((item) => String(item.id) === record.sourceId);
      if (typeof row?.target_user_id === 'string' && row.target_user_id !== userId) {
        return personFromUser(row.target_user_id);
      }
    }
    if (record.sourceType === 'assignment' && record.sourceId) {
      const row = assignmentRows.find((item) => String(item.id) === record.sourceId);
      if (typeof row?.target_user_id === 'string' && row.target_user_id !== userId) {
        return personFromUser(row.target_user_id);
      }
    }
    if (record.sourceType === 'meeting' && record.sourceId) {
      const participants = meetingById.get(record.sourceId)?.participants ?? [];
      const wanted = normalizePersonKey(record.waitingOn);
      const exact = wanted ? participants.find((name) => normalizePersonKey(name) === wanted) : undefined;
      if (exact) return personFromName(exact);
      if (participants.length === 1) return personFromName(participants[0]);
      const partial = wanted
        ? participants.find((name) => {
          const key = normalizePersonKey(name);
          return key.includes(wanted) || wanted.includes(key);
        })
        : undefined;
      if (partial) return personFromName(partial);
    }
    if (jobId) {
      const client = jobClientById.get(jobId);
      if (client) return personFromName(client);
    }
    return null;
  };

  // Add resolved Job and person links for recorded waits so a close can show
  // the next task and learning can use the real person.
  const records = openRecords.map((record) => {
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
    return { ...record, jobId, person: resolveRecordPerson(record, jobId) };
  });

  // Real time between opening and closing, measured in the workspace zone and
  // tagged with the resolved person when the stored row identifies one.
  const history: WaitDurationSample[] = [];
  const historyKeys = new Set<string>();
  const recordedOfferIds = new Set(openRecords.filter((record) => record.sourceType === 'offer' && record.sourceId).map((record) => record.sourceId as string));
  const recordedAssignmentIds = new Set(openRecords.filter((record) => record.sourceType === 'assignment' && record.sourceId).map((record) => record.sourceId as string));
  const addHistory = (
    kind: WaitKind,
    openedAt: string | null | undefined,
    closedAt: string | null | undefined,
    person: { key: string; name: string } | null,
    eventKey?: string,
  ) => {
    if (!openedAt || !closedAt) return;
    if (eventKey) {
      if (historyKeys.has(eventKey)) return;
      historyKeys.add(eventKey);
    }
    const days = calendarDaysBetween(
      localDateInZone(openedAt, timeZone),
      localDateInZone(closedAt, timeZone),
    );
    if (days == null || days < 0) return;
    history.push({
      kind,
      days,
      closedOn: localDateInZone(closedAt, timeZone),
      personKey: person?.key ?? null,
      personName: person?.name ?? null,
    });
  };
  for (const record of records) {
    addHistory(
      record.kind,
      record.sinceDate ?? record.createdAt,
      record.closedAt ?? record.resolvedAt,
      record.person ?? null,
      `record:${record.id}`,
    );
  }
  for (const row of offerRows) {
    if (typeof row.target_user_id !== 'string' || row.target_user_id === userId) continue;
    if (recordedOfferIds.has(String(row.id))) continue;
    let closedAt: string | null = null;
    if (row.status === 'accepted') {
      const task = typeof row.resulting_task_id === 'string' ? taskRows.get(row.resulting_task_id) : undefined;
      closedAt = task?.completed_at ?? (typeof row.resolved_at === 'string' ? row.resolved_at : null);
    } else if ((row.status === 'declined' || row.status === 'cancelled') && typeof row.resolved_at === 'string') {
      closedAt = row.resolved_at;
    }
    if (closedAt) addHistory('team_task', row.created_at, closedAt, personFromUser(row.target_user_id), `offer:${String(row.id)}`);
  }
  for (const row of assignmentRows) {
    if (typeof row.target_user_id !== 'string' || row.target_user_id === userId) continue;
    if (recordedAssignmentIds.has(String(row.id))) continue;
    const doneAt = doneByAssignment.get(String(row.id));
    if (doneAt) addHistory('team_task', row.created_at, doneAt, personFromUser(row.target_user_id), `assignment:${String(row.id)}`);
  }

  const openOfferRows = offerRows.filter((row) => {
    if (typeof row.target_user_id !== 'string' || row.target_user_id === userId) return false;
    if (row.status === 'pending') return true;
    if (row.status === 'accepted' && typeof row.resulting_task_id === 'string') {
      // An accepted pushed task is open only while its task is still open.
      // A completed task closes the wait; it must not stay open as well.
      const task = taskRows.get(row.resulting_task_id);
      const taskStatus = String(task?.status ?? '').toLowerCase();
      return !task || !['done', 'completed', 'closed'].includes(taskStatus);
    }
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
    person: personFromUser(String(row.target_user_id)),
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
      person: personFromUser(String(row.target_user_id)),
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
    timeZone,
    now: new Date().toISOString(),
    owner: {
      id: userId,
      name: ownerIdentity?.name ?? null,
      email: ownerIdentity?.email ?? null,
    },
    records,
    offers,
    assignments,
    evidence,
    timing: { history, overrides, personOverrides, personRouteOverrides, personWindowOverrides },
  });

  // Recent inbound email evidence is metadata only in tool results. Bodies are
  // used privately above to match a wait, then stripped before returning.
  if (result.evidence) {
    result.evidence = {
      ...result.evidence,
      replies: (result.evidence.replies ?? []).map((reply) => ({
        id: reply.id,
        subject: reply.subject,
        fromAddress: reply.fromAddress,
        receivedAt: reply.receivedAt,
        receivedDate: reply.receivedDate,
        linkedTaskId: null,
      })),
    };
  }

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
