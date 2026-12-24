import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { loadWorkspaceContext, WorkspaceContextError } from '@/lib/context/workspaceContext';
import { applyTaskLifecycle, OperationalServiceError, reviseMeeting } from '@/lib/operations/operationalService';
import { suggestReschedule, type BusyInterval } from '@/lib/intelligence/dayIntelligence';
import { offerTask } from '@/lib/teams/taskOffers';
import { createSupabaseTaskOfferStore } from '@/lib/teams/taskOfferStore';
import { sendTaskOfferEmail } from '@/lib/teams/taskOfferEmail';
import { dependencyWritePatch, getTaskReadiness, taskReadinessFields, taskReadinessMap } from '@/lib/taskReadiness';

type DbClient = typeof supabaseAdmin;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function reject(message: string): never {
  throw new OperationalServiceError(message);
}

function validTimestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) && /(?:Z|[+-]\d{2}:\d{2})$/i.test(value);
}

export function validDateValue(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}

function validUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

function assertTimeZone(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 100) reject('timeZone must be a valid IANA time zone.');
  try { new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date(0)); }
  catch { reject('timeZone must be a valid IANA time zone.'); }
  return value;
}

export function zonedLocalDateTimeToUtc(value: unknown, timeZone: unknown): string | null {
  if (typeof value !== 'string' || typeof timeZone !== 'string' || !timeZone.trim()) return null;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/);
  if (!match) return null;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText] = match;
  const year = Number(yearText), month = Number(monthText), day = Number(dayText);
  const hour = Number(hourText), minute = Number(minuteText), second = Number(secondText ?? '0');
  const target = Date.UTC(year, month - 1, day, hour, minute, second);
  const targetDate = new Date(target);
  if (targetDate.getUTCFullYear() !== year || targetDate.getUTCMonth() !== month - 1 ||
      targetDate.getUTCDate() !== day || targetDate.getUTCHours() !== hour ||
      targetDate.getUTCMinutes() !== minute || targetDate.getUTCSeconds() !== second) return null;
  let guess = target;
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    });
    const partsAt = (instant: number) => Object.fromEntries(
      formatter.formatToParts(new Date(instant)).filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]),
    );
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const parts = partsAt(guess);
      const represented = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
      const correction = target - represented;
      guess += correction;
      if (correction === 0) break;
    }
    const resolved = partsAt(guess);
    if (Number(resolved.year) !== year || Number(resolved.month) !== month || Number(resolved.day) !== day ||
        Number(resolved.hour) !== hour || Number(resolved.minute) !== minute || Number(resolved.second) !== second) return null;
    return new Date(guess).toISOString();
  } catch { return null; }
}

export function localDateForZone(value: Date | string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(value));
  const fields = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  return String(fields.year) + '-' + String(fields.month) + '-' + String(fields.day);
}

export function localClockForInstant(value: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(value));
  const fields = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  return String(fields.hour) + ':' + String(fields.minute);
}

export function addDaysToDate(value: string, days: number): string {
  const date = new Date(value + 'T00:00:00.000Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export const DEFAULT_WORKSPACE_TIME_ZONE = 'Pacific/Auckland';

export async function workspaceTimeZone(userId: string, requested?: unknown, db: DbClient = supabaseAdmin): Promise<{ timeZone: string; source: 'request' | 'workspace' | 'workspace_default' }> {
  if (requested !== undefined) return { timeZone: assertTimeZone(requested), source: 'request' };
  const { data, error } = await db.from('user_settings').select('timezone').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  if (typeof data?.timezone === 'string' && data.timezone.trim()) {
    try {
      assertTimeZone(data.timezone);
      return { timeZone: data.timezone, source: 'workspace' };
    } catch { /* fall through to the workspace default */ }
  }
  // Dokkit is a New Zealand workspace. When the stored setting is missing or
  // invalid, use the New Zealand time zone and say so, rather than silently
  // reading dates in UTC.
  return { timeZone: DEFAULT_WORKSPACE_TIME_ZONE, source: 'workspace_default' };
}

function rpcReject(error: { code?: string; message?: string } | null): never {
  const code = error?.code ?? '';
  if (['40001', '23514', '22023', 'P0002', '23505'].includes(code)) reject(error?.message || 'The operation was refused.');
  throw error ?? new Error('RPC failed.');
}

async function readOwnedTask(db: DbClient, userId: string, taskId: string) {
  const { data, error } = await db.from('tasks').select('*').eq('id', taskId).eq('user_id', userId).maybeSingle();
  if (error) throw error;
  if (!data) reject('Task not found in this workspace.');
  return data;
}

/** Add the shared readiness answer and blocker names to task rows read by MCP. */
async function annotateTasksWithReadiness<T extends Record<string, any>>(
  db: DbClient,
  userId: string,
  rows: T[],
) {
  const byId = taskReadinessMap(rows as any[]);
  const missingIds = Array.from(new Set(
    rows
      .map((row) => (typeof row.depends_on_task_id === 'string' ? row.depends_on_task_id.trim() : ''))
      .filter((id) => Boolean(id) && !byId.has(id)),
  ));
  if (missingIds.length > 0) {
    const { data: blockers, error } = await db.from('tasks')
      .select('id,text,status').eq('user_id', userId).in('id', missingIds);
    if (error) throw error;
    for (const blocker of (blockers ?? []) as any[]) byId.set(blocker.id, blocker);
  }
  return rows.map((row) => ({
    ...row,
    ...taskReadinessFields(getTaskReadiness(row, { tasksById: byId })),
  }));
}

export async function listJobs(userId: string, input: { limit?: number; status?: 'open' | 'closed' | 'all' } = {}, db: DbClient = supabaseAdmin) {
  const limit = input.limit ?? 50;
  const status = input.status ?? 'open';
  let query = db.from('jobs')
    .select('id,name,client,location_text,lat,lng,scheduled_date,status,closed_at,created_at,updated_at')
    .eq('user_id', userId);
  if (status !== 'all') query = query.eq('status', status);
  const { data, error } = await query.order('created_at', { ascending: false }).limit(limit);
  if (error) throw error;
  return { jobs: (data ?? []).map((job: any) => ({ ...job, status: job.status ?? 'open' })), status };
}

export async function readJob(userId: string, input: { jobId: string }, db: DbClient = supabaseAdmin) {
  if (!validUuid(input.jobId)) reject('A valid jobId is required.');
  const { data: job, error } = await db.from('jobs').select('*').eq('id', input.jobId).eq('user_id', userId).maybeSingle();
  if (error) throw error;
  if (!job) reject('Job not found in this workspace.');
  const [{ data: tasks, error: taskError }, { data: meetings, error: meetingError }] = await Promise.all([
    db.from('tasks').select('id,text,status,surface_date,due_date,intended_time,time_role,trigger_condition,depends_on_task_id,estimate_mins,completed_at,updated_at')
      .eq('user_id', userId).eq('job_id', input.jobId).order('updated_at', { ascending: false }).limit(200),
    db.from('meetings').select('id,text,kind,status,start_time,planned_date,duration_mins,updated_at')
      .eq('user_id', userId).eq('job_id', input.jobId).order('updated_at', { ascending: false }).limit(200),
  ]);
  if (taskError) throw taskError;
  if (meetingError) throw meetingError;
  const taskRows = await annotateTasksWithReadiness(db, userId, (tasks ?? []) as any[]);
  const meetingRows = meetings ?? [];
  return {
    job: { ...job, status: job.status ?? 'open' },
    tasks: taskRows,
    meetings: meetingRows,
    counts: {
      openTasks: taskRows.filter((task: any) => task.status !== 'done').length,
      doneTasks: taskRows.filter((task: any) => task.status === 'done').length,
      meetings: meetingRows.length,
    },
  };
}

export async function setJobLifecycle(userId: string, input: { jobId: string; expectedUpdatedAt: string; action: 'close' | 'reopen' }, db: DbClient = supabaseAdmin) {
  if (!validUuid(input.jobId)) reject('A valid jobId is required.');
  if (!validTimestamp(input.expectedUpdatedAt)) reject('expectedUpdatedAt must be the Job updated_at value.');
  if (!['close', 'reopen'].includes(input.action)) reject('Job lifecycle action must be close or reopen.');
  const targetStatus = input.action === 'close' ? 'closed' : 'open';
  const { data: current, error } = await db.from('jobs').select('*').eq('id', input.jobId).eq('user_id', userId).maybeSingle();
  if (error) throw error;
  if (!current) reject('Job not found in this workspace.');
  if ((current.status ?? 'open') === targetStatus) {
    return { job: { ...current, status: current.status ?? 'open' }, alreadyApplied: true, verified: true };
  }
  if (current.updated_at !== input.expectedUpdatedAt) reject('This Job changed since it was read. Refresh it before changing status.');
  const now = new Date().toISOString();
  const { data: saved, error: saveError } = await db.from('jobs')
    .update({ status: targetStatus, closed_at: targetStatus === 'closed' ? now : null, updated_at: now })
    .eq('id', input.jobId).eq('user_id', userId).eq('updated_at', input.expectedUpdatedAt)
    .select('*').maybeSingle();
  if (saveError) throw saveError;
  if (!saved) {
    const { data: latest, error: latestError } = await db.from('jobs').select('*').eq('id', input.jobId).eq('user_id', userId).maybeSingle();
    if (latestError) throw latestError;
    if (latest && (latest.status ?? 'open') === targetStatus) return { job: latest, alreadyApplied: true, verified: true };
    reject('This Job changed while its status was being saved. Refresh it and try again.');
  }
  const { data: verified, error: verifyError } = await db.from('jobs').select('*').eq('id', input.jobId).eq('user_id', userId).single();
  if (verifyError || !verified) throw verifyError ?? new Error('Job lifecycle save could not be verified.');
  return { job: verified, alreadyApplied: false, verified: true };
}

export async function readTask(userId: string, input: { taskId: string }, db: DbClient = supabaseAdmin) {
  if (!validUuid(input.taskId)) reject('A valid taskId is required.');
  const task = await readOwnedTask(db, userId, input.taskId);
  const { data: subtasks, error } = await db.from('subtasks')
    .select('id,task_id,text,mins,done,order_index,created_at,updated_at')
    .eq('user_id', userId).eq('task_id', input.taskId).order('order_index', { ascending: true });
  if (error) throw error;
  let blockingTask: { id: string; title: string; status: string } | null = null;
  const dependsOnTaskId = typeof task.depends_on_task_id === 'string' ? task.depends_on_task_id.trim() || null : null;
  if (dependsOnTaskId) {
    const { data: blocker, error: blockerError } = await db.from('tasks')
      .select('id,text,status').eq('id', dependsOnTaskId).eq('user_id', userId).maybeSingle();
    if (blockerError) throw blockerError;
    if (blocker) blockingTask = { id: blocker.id, title: blocker.text, status: blocker.status };
  }
  const readiness = getTaskReadiness(
    { ...task, depends_on_task_id: dependsOnTaskId },
    {
      tasksById: blockingTask
        ? new Map([[blockingTask.id, { id: blockingTask.id, text: blockingTask.title, status: blockingTask.status }]])
        : undefined,
    },
  );
  let job: unknown = null;
  if (task.job_id) {
    const { data: jobRow, error: jobError } = await db.from('jobs').select('id,name,status,client,location_text,scheduled_date').eq('id', task.job_id).eq('user_id', userId).maybeSingle();
    if (!jobError) job = jobRow;
  }
  return {
    task: {
      ...task,
      info: typeof task.info === 'string' && task.info !== '__list__' ? task.info : '',
      notes: typeof task.info === 'string' && task.info !== '__list__' ? task.info : '',
      priority: typeof task.priority === 'number' ? task.priority : 0,
      subtasks: subtasks ?? [],
      job,
      ...taskReadinessFields(readiness),
      dependsOnTaskId,
      blockingTask,
      blockingTaskTitle: readiness.blockingTaskTitle ?? blockingTask?.title ?? null,
    },
  };
}

export async function appendTaskNote(
  userId: string,
  input: { taskId: string; requestId: string; expectedUpdatedAt: string; note: string },
  db: DbClient = supabaseAdmin,
) {
  if (!validUuid(input.taskId) || !validUuid(input.requestId)) reject('Valid taskId and requestId are required.');
  if (!validTimestamp(input.expectedUpdatedAt)) reject('expectedUpdatedAt must be the Task updated_at value.');
  const note = typeof input.note === 'string' ? input.note.trim() : '';
  if (!note || note.length > 2000) reject('A note must contain 1–2000 characters.');
  const { data, error } = await db.rpc('dokkit_append_task_note', {
    p_user_id: userId,
    p_task_id: input.taskId,
    p_request_id: input.requestId,
    p_note: note,
    p_expected_updated_at: input.expectedUpdatedAt,
    p_now: new Date().toISOString(),
  });
  if (error) rpcReject(error);
  const result = (data ?? {}) as Record<string, unknown>;
  // Prefer the full task row returned by the RPC. If the response is partial,
  // read the saved row so notes never come back null or stale.
  let task = result.task as Record<string, unknown> | undefined;
  if (!task || typeof task.info !== 'string' || task.info.trim() === '') task = await readOwnedTask(db, userId, input.taskId);
  const persistedTask = task as Record<string, unknown>;
  const savedNotes = typeof persistedTask.info === 'string' && persistedTask.info !== '__list__' ? persistedTask.info : '';
  return {
    task: { ...persistedTask, info: savedNotes, notes: savedNotes },
    notes: savedNotes,
    alreadyApplied: Boolean(result.alreadyApplied),
    requestReplay: Boolean(result.requestReplay),
    verified: true,
  };
}

async function reopenTaskLifecycle(userId: string, input: { taskId: string; requestId: string; expectedUpdatedAt: string }, db: DbClient) {
  if (!validUuid(input.taskId) || !validUuid(input.requestId)) reject('Valid taskId and requestId are required.');
  if (!validTimestamp(input.expectedUpdatedAt)) reject('expectedUpdatedAt must be copied from the task updated_at value.');
  const task = await readOwnedTask(db, userId, input.taskId);
  if (!['done', 'pending'].includes(task.status)) reject('Only a completed task can be reopened.');
  const { data, error } = await db.rpc('dokkit_task_reopen', {
    p_user_id: userId,
    p_task_id: input.taskId,
    p_request_id: input.requestId,
    p_now: new Date().toISOString(),
    p_expected_updated_at: input.expectedUpdatedAt,
  });
  if (error) rpcReject(error);
  const result = (data ?? {}) as Record<string, unknown>;
  const { data: persisted, error: readBackError } = await db.from('tasks').select('*')
    .eq('id', input.taskId).eq('user_id', userId).single();
  if (readBackError || !persisted) throw readBackError ?? new Error('Task reopen could not be verified.');
  return { action: 'reopen', task: persisted, alreadyApplied: Boolean(result.alreadyApplied), requestReplay: Boolean(result.requestReplay), verified: true };
}

export async function reopenTask(userId: string, input: { taskId: string; requestId: string; expectedUpdatedAt: string }, db: DbClient = supabaseAdmin) {
  return reopenTaskLifecycle(userId, input, db);
}

export async function setTaskStatus(
  userId: string,
  input: { taskId: string; requestId: string; expectedUpdatedAt: string; status: 'open' | 'done' },
  db: DbClient = supabaseAdmin,
) {
  if (!['open', 'done'].includes(input.status)) reject('Task status must be open or done.');
  if (input.status === 'done') return applyTaskLifecycle(userId, { taskId: input.taskId, requestId: input.requestId, expectedUpdatedAt: input.expectedUpdatedAt, action: 'complete' }, db);
  return reopenTaskLifecycle(userId, input, db);
}

export async function readMeeting(userId: string, input: { meetingId: string }, db: DbClient = supabaseAdmin) {
  if (!validUuid(input.meetingId)) reject('A valid meetingId is required.');
  const { data: meeting, error } = await db.from('meetings').select('*').eq('id', input.meetingId).eq('user_id', userId).maybeSingle();
  if (error) throw error;
  if (!meeting) reject('Meeting not found in this workspace.');
  let attendees: Array<{ meeting_id: string; name: string }> = [];
  try {
    const result = await db.from('meeting_participants').select('meeting_id,name').eq('meeting_id', input.meetingId).eq('user_id', userId);
    if (!result.error) attendees = result.data ?? [];
  } catch { attendees = []; }
  return { meeting: { ...meeting, participants: attendees.map((person) => person.name) } };
}

export async function cancelMeeting(
  userId: string,
  input: { meetingId: string; expectedUpdatedAt: string; requestId?: string },
  db: DbClient = supabaseAdmin,
) {
  if (!validUuid(input.meetingId)) reject('A valid meetingId is required.');
  if (!validTimestamp(input.expectedUpdatedAt)) reject('expectedUpdatedAt must be the Meeting updated_at value.');
  const result = await reviseMeeting(userId, {
    meetingId: input.meetingId,
    expectedUpdatedAt: input.expectedUpdatedAt,
    changes: { status: 'cancelled' },
  }, db);
  return { ...result, cancelled: true };
}

export async function rescheduleMeeting(
  userId: string,
  input: {
    meetingId: string;
    expectedUpdatedAt: string;
    startTime?: string | null;
    plannedDate?: string | null;
    timeZone?: string;
    durationMins?: number;
  },
  db: DbClient = supabaseAdmin,
) {
  if (!validUuid(input.meetingId)) reject('A valid meetingId is required.');
  if (!validTimestamp(input.expectedUpdatedAt)) reject('expectedUpdatedAt must be the Meeting updated_at value.');
  if (input.startTime == null && input.plannedDate == null) reject('A meeting needs a date. Supply startTime with timeZone, or plannedDate.');
  const zone = input.startTime != null ? assertTimeZone(input.timeZone) : null;
  let normalizedStart: string | null = null;
  if (input.startTime != null) {
    normalizedStart = zonedLocalDateTimeToUtc(input.startTime, zone);
    if (!normalizedStart) reject('startTime must be a workspace-local YYYY-MM-DDTHH:mm wall clock with a valid IANA timeZone.');
  }
  let resolvedPlanned: string | null = input.plannedDate ?? null;
  if (resolvedPlanned !== null) {
    if (!validDateValue(resolvedPlanned)) reject('plannedDate must be a valid YYYY-MM-DD date or null.');
  }
  if (normalizedStart && zone) {
    const localDate = localDateForZone(normalizedStart, zone);
    if (resolvedPlanned && resolvedPlanned !== localDate) reject('plannedDate does not match the date of startTime.');
    resolvedPlanned = localDate;
  }
  if (!normalizedStart && !resolvedPlanned) reject('A meeting needs a date. Supply startTime with timeZone, or plannedDate.');
  if (input.durationMins !== undefined && (!Number.isInteger(input.durationMins) || input.durationMins < 0 || input.durationMins > 1440)) {
    reject('durationMins must be an integer from 0 to 1440.');
  }
  const changes: Record<string, unknown> = {
    startAt: normalizedStart,
    plannedDate: resolvedPlanned,
    ...(input.durationMins !== undefined ? { durationMins: input.durationMins } : {}),
  };
  const result = await reviseMeeting(userId, {
    meetingId: input.meetingId,
    expectedUpdatedAt: input.expectedUpdatedAt,
    changes: changes as never,
  }, db);
  return { ...result, rescheduled: true, timeZone: zone };
}

export async function searchTasks(
  userId: string,
  input: { query: string; status?: 'open' | 'done' | 'all'; fromDate?: string; toDate?: string; jobId?: string; timeZone?: unknown; limit?: number },
  db: DbClient = supabaseAdmin,
) {
  const query = input.query.trim().toLowerCase();
  if (!query || query.length > 200) reject('query must contain 1–200 characters.');
  const status = input.status ?? 'open';
  if (!['open', 'done', 'all'].includes(status)) reject('status must be open, done or all.');
  if (input.fromDate !== undefined && !validDateValue(input.fromDate)) reject('fromDate must be YYYY-MM-DD.');
  if (input.toDate !== undefined && !validDateValue(input.toDate)) reject('toDate must be YYYY-MM-DD.');
  if (input.fromDate && input.toDate && input.toDate < input.fromDate) reject('toDate must be on or after fromDate.');
  if (input.jobId !== undefined && !validUuid(input.jobId)) reject('jobId must be a valid Job id.');
  const limit = input.limit ?? 30;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) reject('limit must be an integer from 1 to 50.');
  const zoneInfo = await workspaceTimeZone(userId, input.timeZone, db);
  let dbQuery = db.from('tasks')
    .select('id,text,info,status,surface_date,due_date,intended_time,time_role,trigger_condition,depends_on_task_id,estimate_mins,priority,job_id,completed_at,created_at,updated_at')
    .eq('user_id', userId);
  if (input.jobId) dbQuery = dbQuery.eq('job_id', input.jobId);
  const { data, error } = await dbQuery.order('updated_at', { ascending: false }).limit(500);
  if (error) throw error;
  const tasks = await annotateTasksWithReadiness(db, userId, (data ?? []).filter((task: any) => {
    if (status === 'open' && task.status === 'done') return false;
    if (status === 'done' && task.status !== 'done') return false;
    const haystack = `${task.text ?? ''}\n${task.info ?? ''}`.toLowerCase();
    if (!haystack.includes(query)) return false;
    const localDate = task.completed_at && task.status === 'done'
      ? localDateForZone(task.completed_at, zoneInfo.timeZone)
      : task.surface_date ?? task.due_date ?? null;
    if (input.fromDate && (!localDate || localDate < input.fromDate)) return false;
    if (input.toDate && (!localDate || localDate > input.toDate)) return false;
    return true;
  }).slice(0, limit).map((task: any) => ({
    ...task,
    info: typeof task.info === 'string' && task.info !== '__list__' ? task.info : '',
    notes: typeof task.info === 'string' && task.info !== '__list__' ? task.info : '',
    priority: typeof task.priority === 'number' ? task.priority : 0,
  })));
  return { query: input.query, status, timeZone: zoneInfo.timeZone, timeZoneSource: zoneInfo.source, tasks, count: tasks.length };
}

export async function searchMeetings(
  userId: string,
  input: { query: string; status?: 'scheduled' | 'tentative' | 'completed' | 'cancelled' | 'no_show' | 'all'; fromDate?: string; toDate?: string; kind?: string; jobId?: string; timeZone?: unknown; limit?: number },
  db: DbClient = supabaseAdmin,
) {
  const query = input.query.trim().toLowerCase();
  if (!query || query.length > 200) reject('query must contain 1–200 characters.');
  const status = input.status ?? 'all';
  if (!['scheduled', 'tentative', 'completed', 'cancelled', 'no_show', 'all'].includes(status)) reject('Unsupported meeting status.');
  if (input.fromDate !== undefined && !validDateValue(input.fromDate)) reject('fromDate must be YYYY-MM-DD.');
  if (input.toDate !== undefined && !validDateValue(input.toDate)) reject('toDate must be YYYY-MM-DD.');
  if (input.fromDate && input.toDate && input.toDate < input.fromDate) reject('toDate must be on or after fromDate.');
  if (input.jobId !== undefined && !validUuid(input.jobId)) reject('jobId must be a valid Job id.');
  const limit = input.limit ?? 30;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) reject('limit must be an integer from 1 to 50.');
  const zoneInfo = await workspaceTimeZone(userId, input.timeZone, db);
  let dbQuery = db.from('meetings')
    .select('id,text,kind,status,duration_mins,start_time,planned_date,summary,notes,job_id,location_text,updated_at')
    .eq('user_id', userId);
  if (input.jobId) dbQuery = dbQuery.eq('job_id', input.jobId);
  if (status !== 'all') dbQuery = dbQuery.eq('status', status);
  if (input.kind) dbQuery = dbQuery.eq('kind', input.kind);
  const { data, error } = await dbQuery.order('updated_at', { ascending: false }).limit(500);
  if (error) throw error;
  const meetings = (data ?? []).filter((meeting: any) => {
    const haystack = `${meeting.text ?? ''}\n${meeting.notes ?? ''}\n${meeting.summary ?? ''}`.toLowerCase();
    if (!haystack.includes(query)) return false;
    const localDate = meeting.start_time
      ? localDateForZone(meeting.start_time, zoneInfo.timeZone)
      : meeting.planned_date ?? null;
    if (input.fromDate && (!localDate || localDate < input.fromDate)) return false;
    if (input.toDate && (!localDate || localDate > input.toDate)) return false;
    return true;
  }).slice(0, limit).map((meeting: any) => ({
    ...meeting,
    startTimeLocal: meeting.start_time ? localClockForInstant(meeting.start_time, zoneInfo.timeZone) : null,
    timeLabel: meeting.start_time ? null : 'No fixed time',
    timeZone: zoneInfo.timeZone,
  }));
  return { query: input.query, status, timeZone: zoneInfo.timeZone, timeZoneSource: zoneInfo.source, meetings, count: meetings.length };
}

export async function readWeek(
  userId: string,
  input: { startDate: string; timeZone?: unknown; scopes?: string[] },
  db: DbClient = supabaseAdmin,
) {
  if (!validDateValue(input.startDate)) reject('startDate must be a valid YYYY-MM-DD date.');
  const zoneInfo = await workspaceTimeZone(userId, input.timeZone, db);
  const endDate = addDaysToDate(input.startDate, 6);
  const startUtc = zonedLocalDateTimeToUtc(input.startDate + 'T00:00', zoneInfo.timeZone);
  const endUtc = zonedLocalDateTimeToUtc(addDaysToDate(endDate, 1) + 'T00:00', zoneInfo.timeZone);
  if (!startUtc || !endUtc) reject('The date range or time zone could not be resolved.');
  const scopes = new Set(input.scopes ?? []);
  const canTasks = scopes.has('tasks:read') || scopes.has('tasks:manage');
  const canMeetings = scopes.has('meetings:read') || scopes.has('meetings:manage');
  const canJobs = scopes.has('jobs:read') || scopes.has('jobs:manage');
  const canTravel = scopes.has('travel:read') || scopes.has('travel:manage');

  let tasks: any[] = [];
  let meetings: any[] = [];
  let jobs: any[] = [];
  let trips: any[] = [];
  if (canTasks) {
    const result = await db.from('tasks').select('id,text,status,surface_date,due_date,intended_time,time_role,trigger_condition,depends_on_task_id,estimate_mins,priority,job_id,completed_at,updated_at').eq('user_id', userId).order('updated_at', { ascending: false }).limit(500);
    if (result.error) throw result.error;
    tasks = await annotateTasksWithReadiness(db, userId, (result.data ?? []) as any[]);
  }
  if (canMeetings) {
    const result = await db.from('meetings').select('id,text,kind,status,duration_mins,start_time,planned_date,job_id,location_text,updated_at').eq('user_id', userId).order('updated_at', { ascending: false }).limit(500);
    if (result.error) throw result.error;
    meetings = result.data ?? [];
  }
  if (canJobs) {
    const result = await db.from('jobs').select('id,name,client,location_text,scheduled_date,status,updated_at').eq('user_id', userId).order('updated_at', { ascending: false }).limit(300);
    if (result.error) throw result.error;
    jobs = result.data ?? [];
  }
  if (canTravel) {
    const result = await db.from('trips').select('id,name,start_date,end_date,time_zone,intent,updated_at').eq('user_id', userId).lte('start_date', endDate).gte('end_date', input.startDate).order('start_date', { ascending: true }).limit(50);
    if (result.error) throw result.error;
    trips = result.data ?? [];
  }

  const dayDates = Array.from({ length: 7 }, (_, index) => addDaysToDate(input.startDate, index));
  const weekStart = input.startDate;
  const weekEnd = endDate;
  // One task belongs to one day only. A task's surface date places it; a
  // carried task with no later surface enters on the first day of the week.
  // A due date is a deadline, not a span, so it never repeats the task.
  const taskDayById = new Map<string, string>();
  for (const task of tasks) {
    if (task.status === 'done') {
      if (task.completed_at) {
        const completedDay = localDateForZone(task.completed_at, zoneInfo.timeZone);
        if (completedDay >= weekStart && completedDay <= weekEnd) taskDayById.set(task.id, completedDay);
      }
      continue;
    }
    const surface = task.surface_date ? String(task.surface_date).slice(0, 10) : null;
    const due = task.due_date ? String(task.due_date).slice(0, 10) : null;
    if (surface) {
      if (surface >= weekStart && surface <= weekEnd) {
        taskDayById.set(task.id, surface);
      } else if (surface < weekStart && (!due || due >= weekStart)) {
        taskDayById.set(task.id, weekStart);
      }
    } else if (due && due >= weekStart && due <= weekEnd) {
      taskDayById.set(task.id, due);
    }
  }
  const seenMeetingIds = new Set<string>();
  const days = dayDates.map((date) => {
    const dayTasks = tasks.filter((task) => taskDayById.get(task.id) === date).map((task) => ({
      ...task,
      isCarriedForward: task.status !== 'done' && !!task.surface_date && String(task.surface_date).slice(0, 10) < date,
      intendedTime: task.status !== 'done' && task.surface_date && String(task.surface_date).slice(0, 10) < date
        ? null
        : task.intended_time ?? null,
    }));
    const dayMeetings = meetings.filter((meeting) => {
      if (['cancelled', 'completed', 'no_show'].includes(meeting.status ?? 'scheduled')) return false;
      if (meeting.id && seenMeetingIds.has(meeting.id)) return false;
      const matches = meeting.start_time
        ? localDateForZone(meeting.start_time, zoneInfo.timeZone) === date
        : meeting.planned_date === date;
      if (matches && meeting.id) seenMeetingIds.add(meeting.id);
      return matches;
    }).map((meeting) => ({
      ...meeting,
      startTimeLocal: meeting.start_time ? localClockForInstant(meeting.start_time, zoneInfo.timeZone) : null,
      timeLabel: meeting.start_time ? null : 'No fixed time',
    }));
    const dayJobs = jobs.filter((job) => job.scheduled_date === date);
    const dayTrips = trips.filter((trip) => trip.start_date <= date && trip.end_date >= date);
    return {
      date,
      // A day with meetings only stays a date with meetings. Meetings are
      // never copied into tasks, and an empty task list is not a task day.
      kind: dayTasks.length > 0 ? 'tasks' : dayMeetings.length > 0 ? 'meetings' : dayJobs.length > 0 ? 'jobs' : dayTrips.length > 0 ? 'travel' : 'empty',
      tasks: dayTasks,
      meetings: dayMeetings,
      jobs: dayJobs,
      trips: dayTrips,
    };
  });
  const unscheduledTasks = canTasks ? tasks.filter((task) => task.status !== 'done' && !taskDayById.has(task.id)) : [];
  return {
    startDate: input.startDate,
    endDate,
    timeZone: zoneInfo.timeZone,
    timeZoneSource: zoneInfo.source,
    unscheduledTasks,
    availableDomains: {
      tasks: canTasks,
      meetings: canMeetings,
      jobs: canJobs,
      travel: canTravel,
    },
    days,
  };
}

export async function setTaskDependency(
  userId: string,
  input: { taskId: string; dependsOnTaskId: string | null; expectedUpdatedAt: string; triggerCondition?: string | null },
  db: DbClient = supabaseAdmin,
) {
  if (!validUuid(input.taskId)) reject('A valid taskId is required.');
  if (input.dependsOnTaskId !== null && !validUuid(input.dependsOnTaskId)) reject('dependsOnTaskId must be a valid task id or null.');
  if (input.dependsOnTaskId === input.taskId) reject('A task cannot depend on itself.');
  if (!validTimestamp(input.expectedUpdatedAt)) reject('expectedUpdatedAt must be the Task updated_at value.');
  if (input.triggerCondition !== undefined && input.triggerCondition !== null &&
      (typeof input.triggerCondition !== 'string' || input.triggerCondition.length > 500)) reject('triggerCondition must be at most 500 characters or null.');
  const task = await readOwnedTask(db, userId, input.taskId);
  if (input.dependsOnTaskId) {
    await readOwnedTask(db, userId, input.dependsOnTaskId);
    // Refuse a dependency cycle: walk from the proposed dependency upwards.
    let cursor: string | null = input.dependsOnTaskId;
    for (let depth = 0; cursor && depth < 100; depth += 1) {
      if (cursor === input.taskId) reject('That dependency would create a cycle.');
      const lookup: { data: { depends_on_task_id?: string | null } | null; error: unknown } = await db.from('tasks')
        .select('depends_on_task_id').eq('id', cursor).eq('user_id', userId).maybeSingle();
      if (lookup.error) throw lookup.error;
      const nextId = lookup.data?.depends_on_task_id;
      cursor = typeof nextId === 'string' ? nextId : null;
    }
  }
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = {
    ...dependencyWritePatch({
      dependsOnTaskId: input.dependsOnTaskId,
      triggerCondition: input.triggerCondition,
      previous: task,
    }),
    updated_at: now,
  };
  const { data: saved, error } = await db.from('tasks')
    .update(patch)
    .eq('id', input.taskId).eq('user_id', userId).eq('updated_at', input.expectedUpdatedAt)
    .select('*').maybeSingle();
  if (error) throw error;
  if (!saved) reject('This Task changed since it was read. Refresh it before changing its dependency.');
  const [annotated] = await annotateTasksWithReadiness(db, userId, [saved as Record<string, any>]);
  return { task: annotated, previousTask: task, verified: true };
}

export async function recordConstraint(
  userId: string,
  input: { requestId: string; text: string; triggerCondition?: string | null; surfaceDate?: string | null; jobId?: string | null },
  db: DbClient = supabaseAdmin,
) {
  if (!validUuid(input.requestId)) reject('A valid requestId is required.');
  const text = typeof input.text === 'string' ? input.text.trim() : '';
  if (!text || text.length > 500) reject('Constraint text must contain 1–500 characters.');
  const trigger = typeof input.triggerCondition === 'string' && input.triggerCondition.trim()
    ? input.triggerCondition.trim().slice(0, 500)
    : text;
  if (input.surfaceDate !== undefined && input.surfaceDate !== null && !validDateValue(input.surfaceDate)) reject('surfaceDate must be YYYY-MM-DD or null.');
  if (input.jobId !== undefined && input.jobId !== null && !validUuid(input.jobId)) reject('jobId must be a valid Job id or null.');
  const { data: existing, error: existingError } = await db.from('tasks')
    .select('*').eq('id', input.requestId).eq('user_id', userId).maybeSingle();
  if (existingError) throw existingError;
  if (existing) {
    if (existing.user_id !== userId) reject('This requestId is already in use.');
    return { task: existing, alreadyApplied: true, verified: true };
  }
  if (input.jobId) {
    const { data: job, error: jobError } = await db.from('jobs').select('id').eq('id', input.jobId).eq('user_id', userId).maybeSingle();
    if (jobError) throw jobError;
    if (!job) reject('Job not found in this workspace.');
  }
  const { data: saved, error } = await db.from('tasks').insert({
    id: input.requestId,
    user_id: userId,
    text,
    info: text,
    status: 'pending',
    source: 'came_up',
    estimate_mins: 0,
    logged_mins: 0,
    due_today: false,
    order_index: 0,
    surface_date: input.surfaceDate ?? null,
    due_date: null,
    intended_time: null,
    location_text: null,
    lat: null,
    lng: null,
    drive_mins_to_next: 0,
    route_polyline: null,
    job_id: input.jobId ?? null,
    priority: 0,
    original_input: text,
    time_role: 'conditional',
    trigger_condition: trigger,
    depends_on_task_id: null,
    created_via: 'claude',
  }).select('*').single();
  if (error) {
    if (error.code === '23505') {
      const { data: retry } = await db.from('tasks').select('*').eq('id', input.requestId).eq('user_id', userId).maybeSingle();
      if (retry) return { task: retry, alreadyApplied: true, verified: true };
    }
    throw error;
  }
  return { task: saved, alreadyApplied: false, verified: true };
}

export async function createWait(
  userId: string,
  input: {
    requestId: string;
    title: string;
    kind: 'quote' | 'email' | 'team_task' | 'meeting_ask' | 'other';
    waitingOn: string;
    sinceDate?: string | null;
    followUpOn?: string | null;
    followUpDefault?: 'task' | 'email' | 'message' | null;
    note?: string | null;
    sourceType?: 'job' | 'task' | 'meeting' | 'offer' | 'assignment' | 'other' | null;
    sourceId?: string | null;
    followUpTaskId?: string | null;
  },
  db: DbClient = supabaseAdmin,
) {
  if (!validUuid(input.requestId)) reject('A valid requestId is required.');
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const waitingOn = typeof input.waitingOn === 'string' ? input.waitingOn.trim() : '';
  if (!title || title.length > 200) reject('Wait title must contain 1–200 characters.');
  if (!['quote', 'email', 'team_task', 'meeting_ask', 'other'].includes(input.kind)) reject('Unsupported wait kind.');
  if (!waitingOn || waitingOn.length > 200) reject('waitingOn must contain 1–200 characters.');
  for (const [label, value] of [['sinceDate', input.sinceDate], ['followUpOn', input.followUpOn]] as const) {
    if (value !== undefined && value !== null && !validDateValue(value)) reject(label + ' must be YYYY-MM-DD or null.');
  }
  if (input.followUpDefault !== undefined && input.followUpDefault !== null && !['task', 'email', 'message'].includes(input.followUpDefault)) reject('Unsupported followUpDefault.');
  if (input.sourceType !== undefined && input.sourceType !== null && !['job', 'task', 'meeting', 'offer', 'assignment', 'other'].includes(input.sourceType)) reject('Unsupported sourceType.');
  if (input.note !== undefined && input.note !== null && (typeof input.note !== 'string' || input.note.length > 1000)) reject('note must be at most 1000 characters.');
  if (input.followUpTaskId) await readOwnedTask(db, userId, input.followUpTaskId);
  if (input.sourceType && input.sourceType !== 'other' && input.sourceId) {
    const table = input.sourceType === 'job' ? 'jobs' : input.sourceType === 'task' ? 'tasks' : input.sourceType === 'meeting' ? 'meetings' : null;
    if (table) {
      if (!validUuid(input.sourceId)) reject('sourceId must be a valid id for the source type.');
      const { data: source, error: sourceError } = await db.from(table).select('id').eq('id', input.sourceId).eq('user_id', userId).maybeSingle();
      if (sourceError) throw sourceError;
      if (!source) reject('Source record not found in this workspace.');
    }
  }
  const { data: existing, error: existingError } = await db.from('waiting_items')
    .select('*').eq('id', input.requestId).eq('user_id', userId).maybeSingle();
  if (existingError) throw existingError;
  if (existing) return { wait: existing, alreadyApplied: true, verified: true };
  const now = new Date().toISOString();
  const { data: saved, error } = await db.from('waiting_items').insert({
    id: input.requestId,
    user_id: userId,
    title,
    kind: input.kind,
    waiting_on: waitingOn,
    since_date: input.sinceDate ?? null,
    follow_up_on: input.followUpOn ?? null,
    follow_up_default: input.followUpDefault ?? null,
    note: input.note ?? null,
    source_type: input.sourceType ?? null,
    source_id: input.sourceId ?? null,
    follow_up_task_id: input.followUpTaskId ?? null,
    created_at: now,
    updated_at: now,
  }).select('*').single();
  if (error) {
    if (error.code === '23505') {
      const { data: retry } = await db.from('waiting_items').select('*').eq('id', input.requestId).eq('user_id', userId).maybeSingle();
      if (retry) return { wait: retry, alreadyApplied: true, verified: true };
    }
    throw error;
  }
  return { wait: saved, alreadyApplied: false, verified: true };
}

export async function resolveWait(
  userId: string,
  input: { waitId: string; expectedUpdatedAt: string; outcome?: 'accepted' | 'declined' | null; note?: string | null },
  db: DbClient = supabaseAdmin,
) {
  if (!validUuid(input.waitId)) reject('A valid waitId is required.');
  if (!validTimestamp(input.expectedUpdatedAt)) reject('expectedUpdatedAt must be the wait updated_at value.');
  if (input.outcome !== undefined && input.outcome !== null && !['accepted', 'declined'].includes(input.outcome)) reject('outcome must be accepted, declined or null.');
  if (input.note !== undefined && input.note !== null && (typeof input.note !== 'string' || input.note.length > 1000)) reject('note must be at most 1000 characters.');
  const { data: current, error: readError } = await db.from('waiting_items').select('*')
    .eq('id', input.waitId).eq('user_id', userId).maybeSingle();
  if (readError) throw readError;
  if (!current) reject('Wait not found in this workspace.');
  if (current.closed_at || current.resolved_at) return { wait: current, resolved: true, alreadyApplied: true, verified: true };
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = {
    resolved_at: now,
    closed_at: now,
    closed_reason: 'owner_closed',
    closed_evidence: { reason: 'owner_closed', at: now, ...(input.note ? { note: input.note } : {}) },
    updated_at: now,
    ...(input.outcome ? { outcome: input.outcome, outcome_at: now } : {}),
  };
  const { data: saved, error } = await db.from('waiting_items')
    .update(patch)
    .eq('id', input.waitId).eq('user_id', userId).eq('updated_at', input.expectedUpdatedAt)
    .is('resolved_at', null).is('closed_at', null)
    .select('*').maybeSingle();
  if (error) throw error;
  if (!saved) reject('This wait changed since it was read. Refresh it and try again.');
  return { wait: saved, resolved: true, alreadyApplied: false, verified: true };
}

export async function listTrips(userId: string, input: { limit?: number } = {}, db: DbClient = supabaseAdmin) {
  const limit = input.limit ?? 50;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) reject('limit must be an integer from 1 to 100.');
  const { data, error } = await db.from('trips')
    .select('id,name,start_date,end_date,time_zone,intent,updated_at')
    .eq('user_id', userId).order('start_date', { ascending: false }).limit(limit);
  if (error) throw error;
  return { trips: data ?? [] };
}

export async function readTrip(userId: string, input: { tripId: string }, db: DbClient = supabaseAdmin) {
  if (!validUuid(input.tripId)) reject('A valid tripId is required.');
  const { data: trip, error } = await db.from('trips').select('*').eq('id', input.tripId).eq('user_id', userId).maybeSingle();
  if (error) throw error;
  if (!trip) reject('Trip not found in this workspace.');
  const { data: days, error: dayError } = await db.from('trip_days')
    .select('id,trip_id,date,day_start,day_end,arrival_time,departure_time,notes,base_location_text,base_lat,base_lng,drive_from_base_mins,updated_at')
    .eq('trip_id', input.tripId).order('date', { ascending: true });
  if (dayError) throw dayError;
  const dayIds = (days ?? []).map((day: any) => day.id);
  const { data: activities, error: activityError } = dayIds.length
    ? await db.from('activities').select('id,trip_day_id,text,activity_type,estimate_mins,presence,status,order_index,location_text,lat,lng,job_id,drive_mins_to_next,time_type,fixed_time,stop_kind,updated_at').eq('user_id', userId).in('trip_day_id', dayIds).order('order_index', { ascending: true })
    : { data: [], error: null };
  if (activityError) throw activityError;
  let meetings: any[] = [];
  try {
    const result = await db.from('meetings').select('id,text,kind,status,start_time,planned_date,duration_mins,location_text,job_id,updated_at').eq('user_id', userId).eq('trip_id', input.tripId).order('start_time', { ascending: true }).limit(200);
    if (!result.error) meetings = result.data ?? [];
  } catch { meetings = []; }
  return {
    trip,
    days: (days ?? []).map((day: any) => ({
      ...day,
      activities: (activities ?? []).filter((activity: any) => activity.trip_day_id === day.id),
    })),
    meetings,
    counts: { days: (days ?? []).length, activities: (activities ?? []).length, meetings: meetings.length },
  };
}

function provenanceFrom(input: { tokenId?: string | null; authMethod?: string | null }) {
  return {
    tokenId: validUuid(input.tokenId) ? input.tokenId : null,
    authMethod: typeof input.authMethod === 'string' ? input.authMethod : null,
  };
}

export async function deleteAgentTask(
  userId: string,
  input: {
    taskId: string;
    requestId: string;
    expectedUpdatedAt: string;
    reason?: string;
    tokenId?: string | null;
    authMethod?: string | null;
  },
  db: DbClient = supabaseAdmin,
) {
  if (!validUuid(input.taskId) || !validUuid(input.requestId)) reject('Valid taskId and requestId are required.');
  if (!validTimestamp(input.expectedUpdatedAt)) reject('expectedUpdatedAt must be the Task updated_at value.');
  if (input.reason !== undefined && (typeof input.reason !== 'string' || input.reason.length > 300)) reject('reason must be at most 300 characters.');
  const provenance = provenanceFrom(input);
  const { data, error } = await db.rpc('dokkit_delete_agent_task', {
    p_user_id: userId,
    p_task_id: input.taskId,
    p_request_id: input.requestId,
    p_expected_updated_at: input.expectedUpdatedAt,
    p_reason: input.reason ?? null,
    p_token_id: provenance.tokenId,
    p_auth_method: provenance.authMethod,
    p_now: new Date().toISOString(),
  });
  if (error) rpcReject(error);
  const result = (data ?? {}) as Record<string, unknown>;
  return {
    deleted: result.deleted !== false,
    deletionId: result.deletionId,
    taskId: result.taskId ?? input.taskId,
    createdVia: result.createdVia,
    alreadyApplied: Boolean(result.alreadyApplied),
    requestReplay: Boolean(result.requestReplay),
    auditRecorded: true,
    undoAvailable: true,
    verified: true,
  };
}

export async function pushTaskToTeam(
  userId: string,
  input: {
    teamId: string;
    targetUserId: string;
    taskId: string;
    title?: string;
    notes?: string | null;
    suggestedMins?: number | null;
  },
  db: DbClient = supabaseAdmin,
) {
  if (!validUuid(input.teamId)) reject('teamId must be a valid team id.');
  if (!validUuid(input.targetUserId)) reject('targetUserId must be a valid teammate id.');
  if (!validUuid(input.taskId)) reject('taskId must be a valid task id.');
  const task = await readOwnedTask(db, userId, input.taskId);
  if (['done', 'completed', 'closed'].includes(String(task.status))) reject('A completed task cannot be sent to a teammate.');
  const title = typeof input.title === 'string' && input.title.trim() ? input.title.trim() : String(task.text ?? '').trim();
  if (!title || title.length > 140) reject('title must contain 1–140 characters.');
  const notes = input.notes !== undefined
    ? input.notes
    : (typeof task.info === 'string' && task.info && task.info !== '__list__' ? task.info : null);
  if (notes !== null && (typeof notes !== 'string' || notes.length > 2000)) reject('notes must be at most 2000 characters or null.');
  const suggestedMins = input.suggestedMins !== undefined
    ? input.suggestedMins
    : (Number.isFinite(Number(task.estimate_mins)) ? Math.max(0, Math.min(1440, Math.round(Number(task.estimate_mins)))) : null);
  if (suggestedMins !== null && (!Number.isInteger(suggestedMins) || suggestedMins < 0 || suggestedMins > 1440)) reject('suggestedMins must be an integer from 0 to 1440 or null.');
  const result = await offerTask(
    createSupabaseTaskOfferStore(db as never),
    { actorId: userId, teamId: input.teamId, targetUserId: input.targetUserId, taskId: input.taskId, title, notes, suggestedMins },
    sendTaskOfferEmail,
  );
  if (!result.ok) reject(result.error);
  return { pushed: true, offer: result.value, verified: true };
}

export async function undoLatestTaskAction(
  userId: string,
  input: { taskId: string; requestId: string; deletionId?: string },
  db: DbClient = supabaseAdmin,
) {
  if (!validUuid(input.taskId) || !validUuid(input.requestId)) reject('Valid taskId and requestId are required.');
  if (input.deletionId !== undefined) {
    if (!validUuid(input.deletionId)) reject('deletionId must be a valid deletion id.');
    return undoAgentTaskDelete(userId, { deletionId: input.deletionId, requestId: input.requestId }, db);
  }
  const { data: deletion, error } = await db.from('dokkit_agent_task_deletions')
    .select('id,undone_at')
    .eq('user_id', userId).eq('task_id', input.taskId)
    .order('deleted_at', { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  if (!deletion || deletion.undone_at) reject('No undoable agent task action was found for this task.');
  return undoAgentTaskDelete(userId, { deletionId: String(deletion.id), requestId: input.requestId }, db);
}

export async function undoAgentTaskDelete(
  userId: string,
  input: { deletionId: string; requestId: string; authMethod?: string | null; tokenId?: string | null },
  db: DbClient = supabaseAdmin,
) {
  if (!validUuid(input.deletionId) || !validUuid(input.requestId)) reject('Valid deletionId and requestId are required.');
  const { data, error } = await db.rpc('dokkit_undo_agent_task_delete', {
    p_user_id: userId,
    p_deletion_id: input.deletionId,
    p_request_id: input.requestId,
    p_now: new Date().toISOString(),
  });
  if (error) rpcReject(error);
  const result = (data ?? {}) as Record<string, unknown>;
  let task = result.task as Record<string, unknown> | undefined;
  if (!task && validUuid(result.taskId)) {
    const { data: restored, error: readError } = await db.from('tasks').select('*').eq('id', result.taskId).eq('user_id', userId).maybeSingle();
    if (!readError && restored) task = restored;
  }
  return {
    restored: result.restored !== false,
    deletionId: result.deletionId ?? input.deletionId,
    taskId: result.taskId,
    task,
    alreadyApplied: Boolean(result.alreadyApplied),
    requestReplay: Boolean(result.requestReplay),
    verified: true,
  };
}

function wallDateForInstant(value: Date | string, timeZone: string): Date {
  const fields = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(value)).filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]),
  );
  return new Date(
    Number(fields.year), Number(fields.month) - 1, Number(fields.day),
    Number(fields.hour), Number(fields.minute), 0, 0,
  );
}

function wallDateFromParts(day: string, clock = '09:00'): Date {
  const [year, month, date] = day.split('-').map(Number);
  const [hour, minute] = clock.split(':').map(Number);
  return new Date(year, month - 1, date, hour || 0, minute || 0, 0, 0);
}

function clockToMins(value: unknown, fallback: number): number {
  if (typeof value !== 'string') return fallback;
  const match = /^(\d{1,2}):(\d{2})/.exec(value);
  if (!match) return fallback;
  return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * Read-only reschedule suggestion for MCP. It reads the same task, linked Job
 * and commitments as the app and calls the shared suggestion engine.
 */
export async function suggestTaskReschedule(
  userId: string,
  input: { taskId: string; phrase: string; timeZone?: unknown },
  db: DbClient = supabaseAdmin,
) {
  if (!validUuid(input.taskId)) reject('A valid taskId is required.');
  const phrase = typeof input.phrase === 'string' ? input.phrase.trim() : '';
  if (!phrase || phrase.length > 300) reject('phrase must contain 1–300 characters.');
  if (input.timeZone !== undefined) assertTimeZone(input.timeZone);

  let workspace;
  try {
    workspace = await loadWorkspaceContext({
      userId,
      scope: 'lookahead',
      timeZone: typeof input.timeZone === 'string' ? input.timeZone : null,
      horizonDays: 21,
      maxTasks: 500,
      maxJobs: 1000,
      maxMeetings: 500,
      maxEvents: 500,
      maxTrips: 50,
      maxTripDays: 200,
      maxActivities: 500,
      focusTaskId: input.taskId,
      strictWorkspaceTimeZone: false,
    }, db as unknown as typeof supabaseAdmin);
  } catch (error) {
    if (error instanceof WorkspaceContextError) {
      if (error.code === 'invalid_time_zone') reject('timeZone must be a valid IANA time zone.');
      throw error.causeValue ?? error;
    }
    throw error;
  }
  const zoneInfo = { timeZone: workspace.timeZone, source: workspace.timeZoneSource };
  const task = workspace.records.focusTask ?? workspace.records.tasks.find((item) => item.id === input.taskId) ?? null;
  if (!task) reject('Task not found in this workspace.');
  if (task.status === 'done') reject('Only an open Task can be rescheduled.');

  const now = new Date(workspace.nowIso);
  const todayWall = wallDateForInstant(now, zoneInfo.timeZone);

  const commitments: BusyInterval[] = [];
  // Fixed-time Tasks are part of the day plan too. Keep the focus task out so
  // a reschedule never clashes with itself, and skip conditional constraints.
  for (const item of workspace.records.tasks as any[]) {
    if (item.id === input.taskId || item.status === 'done') continue;
    if (!getTaskReadiness(item).ready || item.time_role === 'deadline') continue;
    if (!item.intended_time || !item.surface_date) continue;
    const day = String(item.surface_date).slice(0, 10);
    const clock = String(item.intended_time).slice(0, 5);
    if (!/^\d{2}:\d{2}$/.test(clock)) continue;
    const start = wallDateFromParts(day, clock);
    const level = typeof item.estimate_mins === 'number' && Number.isFinite(item.estimate_mins) ? item.estimate_mins : 0;
    const used = typeof item.logged_mins === 'number' && Number.isFinite(item.logged_mins) ? item.logged_mins : 0;
    const mins = Math.max(0, level - used);
    const end = new Date(start.getTime() + Math.max(mins, 1) * 60000);
    commitments.push({ start, end, title: item.text?.trim() || 'Task', kind: 'block' });
  }
  for (const meeting of workspace.records.meetings as any[]) {
    if (['cancelled', 'completed', 'no_show'].includes(meeting.status ?? 'scheduled')) continue;
    if (!meeting.start_time || !(Number(meeting.duration_mins) > 0)) continue;
    const start = wallDateForInstant(meeting.start_time, zoneInfo.timeZone);
    const end = new Date(start.getTime() + Number(meeting.duration_mins) * 60000);
    commitments.push({ start, end, title: meeting.text?.trim() || 'Meeting', kind: 'meeting' });
  }
  for (const event of workspace.records.calendarEvents as any[]) {
    if (event.status === 'cancelled') continue;
    const start = wallDateForInstant(event.start_at, zoneInfo.timeZone);
    const end = wallDateForInstant(event.end_at, zoneInfo.timeZone);
    if (end.getTime() <= start.getTime()) continue;
    commitments.push({ start, end, title: event.title?.trim() || 'Calendar event', kind: 'calendar', allDay: Boolean(event.all_day) });
  }
  const trips = workspace.records.trips as any[];
  if (trips.length > 0) {
    const tripDays = workspace.records.tripDays as any[];
    if (tripDays.length > 0) {
      const dayById = new Map(tripDays.map((day: any) => [day.id, day]));
      for (const activity of workspace.records.activities as any[]) {
        if ((activity.status ?? 'pending') === 'done') continue;
        const tripDay = dayById.get(activity.trip_day_id);
        if (!tripDay?.date) continue;
        if (activity.presence === 'all_day' || activity.presence === 'work_hours') {
          commitments.push({
            start: wallDateFromParts(tripDay.date, '00:00'),
            end: wallDateFromParts(addDaysToDate(tripDay.date, 1), '00:00'),
            title: activity.text?.trim() || 'Travel', kind: 'travel', allDay: true,
          });
          continue;
        }
        if (activity.fixed_time && (activity.time_type === 'fixed' || activity.presence === 'fixed')) {
          const start = wallDateFromParts(tripDay.date, activity.fixed_time);
          const mins = Number(activity.estimate_mins);
          const end = new Date(start.getTime() + (Number.isFinite(mins) && mins > 0 ? mins : 0) * 60000);
          if (end.getTime() > start.getTime()) {
            commitments.push({ start, end, title: activity.text?.trim() || 'Travel', kind: 'travel' });
          }
        }
      }
    }
  }

  const settings = workspace.records.settings as any;
  const workStartMins = clockToMins(settings?.work_start, 8 * 60);
  const workEndMins = clockToMins(settings?.work_end, 16 * 60);
  const workDays = Array.isArray(settings?.work_days) && settings.work_days.length > 0
    ? settings.work_days.map(Number).filter((day: number) => Number.isInteger(day) && day >= 0 && day <= 6)
    : [1, 2, 3, 4, 5];
  const jobRow = task.job_id
    ? (workspace.records.jobs as any[]).find((job) => job.id === task.job_id) ?? null
    : null;
  return {
    timeZone: zoneInfo.timeZone,
    timeZoneSource: zoneInfo.source,
    suggestion: suggestReschedule({
      task: task as any,
      phrase,
      now: todayWall,
      commitments,
      workStartMins,
      workEndMins,
      workDays,
      job: jobRow ? { id: jobRow.id, name: jobRow.name, date: jobRow.scheduled_date ?? null, endsAt: null } : null,
    }),
  };
}
