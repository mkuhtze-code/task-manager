import { supabaseAdmin } from '@/lib/supabaseAdmin';
import type { CaptureProposalItem } from '@/lib/capture/proposal';
import { closeCompletionLoop } from '@/lib/thinking/evidence/closeCompletionLoop';
import { fetchDurationMemory } from '@/lib/thinking/loadDurationHistory';
import { isStarterTask } from '@/lib/starterPack';
import { releaseCompletedTaskContext } from '@/lib/engine/taskLifecycle';
import { isEngineRequest, isWorkingMemorySnapshot } from '@/lib/engine/persistValidation';
import { emptyWorkingMemory } from '@/lib/engine/workingMemory';

type DbClient = typeof supabaseAdmin;
type SubtaskChanges = { text?: string; mins?: number; done?: boolean };
type InboxChanges = Partial<Pick<CaptureProposalItem, 'summary' | 'info' | 'surfaceDate' | 'dueDate' | 'intendedTime' | 'estimateMins' | 'jobId' | 'locationText' | 'existingTaskId'>>;

/** Domain failures are safe to return to an authenticated operational client. */
export class OperationalServiceError extends Error {
  constructor(message: string, readonly code = 'operation_rejected') {
    super(message);
    this.name = 'OperationalServiceError';
  }
}

function reject(message: string): never {
  throw new OperationalServiceError(message);
}

async function loadEditableBatch(
  db: DbClient,
  userId: string,
  batchId: string,
  allowedStatuses: string[] = ['needs_review', 'approved'],
) {
  const { data: batch, error } = await db.from('integration_proposals')
    .select('id,status,expires_at,proposals,updated_at')
    .eq('id', batchId).eq('user_id', userId)
    .in('status', allowedStatuses).maybeSingle();
  if (error) throw error;
  if (!batch) reject('Incoming batch not found or no longer editable.');
  // A committed batch remains replayable after its review expiry; it is never
  // reopened or mutated by this read-only recovery path.
  if (batch.status !== 'committed' && new Date(batch.expires_at).getTime() <= Date.now()) reject('This Incoming batch has expired.');
  if (!Array.isArray(batch.proposals)) reject('Stored proposal data is invalid.');
  return batch;
}

export async function createSubtask(
  userId: string,
  input: { taskId: string; requestId: string; text: string; mins?: number },
  db: DbClient = supabaseAdmin,
) {
  const { data: task, error: taskError } = await db.from('tasks').select('id,status')
    .eq('id', input.taskId).eq('user_id', userId).maybeSingle();
  if (taskError) throw taskError;
  if (!task || ['done', 'completed', 'closed'].includes(task.status)) {
    reject('Parent task must exist and remain open in this workspace.');
  }

  const mins = input.mins ?? 0;
  const { data: existing, error: existingError } = await db.from('subtasks')
    .select('id,task_id,text,mins,done,order_index,updated_at').eq('id', input.requestId)
    .eq('user_id', userId).maybeSingle();
  if (existingError) throw existingError;
  if (existing) {
    if (existing.task_id !== input.taskId || existing.text !== input.text.trim() || existing.mins !== mins) {
      reject('This requestId was already used for different subtask details.');
    }
    return { subtask: existing, alreadyExisted: true };
  }

  const { data: last, error: orderError } = await db.from('subtasks').select('order_index')
    .eq('user_id', userId).eq('task_id', input.taskId)
    .order('order_index', { ascending: false }).limit(1).maybeSingle();
  if (orderError) throw orderError;

  const { data: created, error: createError } = await db.from('subtasks').insert({
    id: input.requestId,
    user_id: userId,
    task_id: input.taskId,
    text: input.text.trim(),
    mins,
    done: false,
    order_index: (last?.order_index ?? -1) + 1,
  }).select('id,task_id,text,mins,done,order_index,created_at,updated_at').single();

  if (createError) {
    if (createError.code === '23505') {
      const { data: raced, error: raceError } = await db.from('subtasks')
        .select('id,task_id,text,mins,done,order_index,updated_at').eq('id', input.requestId)
        .eq('user_id', userId).maybeSingle();
      if (raceError) throw raceError;
      if (raced && raced.task_id === input.taskId && raced.text === input.text.trim() && raced.mins === mins) {
        return { subtask: raced, alreadyExisted: true };
      }
      reject('This requestId was concurrently used for different subtask details.');
    }
    throw createError;
  }
  if (!created) throw new Error('Subtask insert returned no record.');

  const { data: verified, error: verifyError } = await db.from('subtasks')
    .select('id,task_id,text,mins,done,order_index,updated_at').eq('id', created.id)
    .eq('user_id', userId).single();
  if (verifyError || !verified) throw verifyError ?? new Error('Subtask write could not be verified.');
  return { subtask: verified, alreadyExisted: false };
}

export async function reviseSubtask(
  userId: string,
  input: { taskId: string; subtaskId: string; expectedUpdatedAt: string; changes: SubtaskChanges },
  db: DbClient = supabaseAdmin,
) {
  if (!validTimestamp(input.expectedUpdatedAt)) reject('expectedUpdatedAt must be copied from the subtask updated_at value.');
  const { data: task, error: taskError } = await db.from('tasks').select('id')
    .eq('id', input.taskId).eq('user_id', userId).maybeSingle();
  if (taskError) throw taskError;
  if (!task) reject('Parent task not found in this workspace.');

  const update: Record<string, unknown> = {};
  if (input.changes.text !== undefined) update.text = input.changes.text.trim();
  if (input.changes.mins !== undefined) update.mins = input.changes.mins;
  if (input.changes.done !== undefined) update.done = input.changes.done;
  const { data: current, error: readError } = await db.from('subtasks').select('*')
    .eq('id', input.subtaskId).eq('task_id', input.taskId).eq('user_id', userId).maybeSingle();
  if (readError) throw readError;
  if (!current) reject('Subtask not found under this parent task in this workspace.');
  if (current.updated_at !== input.expectedUpdatedAt) {
    if (revisionValuesMatch(current, update)) return { subtask: current, alreadyApplied: true, verified: true };
    reject('This subtask changed since it was read. Refresh it before revising.');
  }
  const { data: saved, error } = await db.from('subtasks').update({ ...update, updated_at: new Date().toISOString() })
    .eq('id', input.subtaskId).eq('task_id', input.taskId).eq('user_id', userId)
    .eq('updated_at', input.expectedUpdatedAt).select('*').maybeSingle();
  if (error) throw error;
  if (!saved) {
    const { data: latest, error: latestError } = await db.from('subtasks').select('*')
      .eq('id', input.subtaskId).eq('task_id', input.taskId).eq('user_id', userId).maybeSingle();
    if (latestError) throw latestError;
    if (latest && revisionValuesMatch(latest, update)) return { subtask: latest, alreadyApplied: true, verified: true };
    reject('This subtask changed while the revision was being saved. Refresh it and try again.');
  }
  const { data: verified, error: verifyError } = await db.from('subtasks').select('*')
    .eq('id', input.subtaskId).eq('task_id', input.taskId).eq('user_id', userId).single();
  if (verifyError || !verified) throw verifyError ?? new Error('Subtask revision could not be verified.');
  return { subtask: verified, alreadyApplied: false, verified: true };
}

type RevisionPatch = Record<string, unknown>;

function validTimestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) && /(?:Z|[+-]\d{2}:\d{2})$/i.test(value);
}
function validDateValue(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}
function validClock(value: unknown): value is string {
  return typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}
function revisionValuesMatch(current: Record<string, unknown>, patch: RevisionPatch) {
  return Object.entries(patch).every(([key, requested]) => {
    const existing = current[key];
    if (existing === requested) return true;
    if (requested === null || existing === null || requested === undefined || existing === undefined) return false;
    if (typeof requested === 'number' || (typeof requested === 'string' && requested.trim() !== '' && Number.isFinite(Number(requested)))) {
      if (typeof existing === 'number' || (typeof existing === 'string' && existing.trim() !== '' && Number.isFinite(Number(existing)))) return Number(existing) === Number(requested);
    }
    if (typeof requested === 'string' && typeof existing === 'string' && /^\d{2}:\d{2}$/.test(requested) && /^\d{2}:\d{2}:\d{2}$/.test(existing)) return requested === existing.slice(0, 5);
    return false;
  });
}

function validateJobLink(jobId: unknown): jobId is string | null {
  return jobId === null || (typeof jobId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(jobId));
}

async function assertOwnedJob(db: DbClient, userId: string, jobId: string | null) {
  if (!jobId) return;
  const { data, error } = await db.from('jobs').select('id').eq('id', jobId).eq('user_id', userId).maybeSingle();
  if (error) throw error;
  if (!data) reject('The selected Job does not belong to this workspace.');
}

async function applyVersionedRevision(
  db: DbClient,
  tableName: 'jobs' | 'meetings' | 'activities',
  userId: string,
  entityId: string,
  expectedUpdatedAt: string,
  patch: RevisionPatch,
  parentFilter?: { column: string; value: string },
) {
  const table = (db as any).from(tableName);
  const { data: current, error: readError } = await table.select('*').eq('id', entityId).eq('user_id', userId).maybeSingle();
  if (readError) throw readError;
  if (!current) reject(`${tableName === 'activities' ? 'Travel activity' : tableName.slice(0, -1)} not found in this workspace.`);
  const sameValues = revisionValuesMatch(current, patch);
  if (current.updated_at !== expectedUpdatedAt) {
    if (sameValues) return { record: current, alreadyApplied: true, verified: true, planningImpact: { recomputesOnNextRead: true, persistedScheduleChanged: false } };
    reject('This record changed since it was read. Refresh it before revising.');
  }

  let updateQuery = table.update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', entityId).eq('user_id', userId).eq('updated_at', expectedUpdatedAt);
  if (parentFilter) updateQuery = updateQuery.eq(parentFilter.column, parentFilter.value);
  const { data: saved, error: updateError } = await updateQuery.select('*').maybeSingle();
  if (updateError) throw updateError;
  if (!saved) {
    const { data: latest, error: latestError } = await table.select('*').eq('id', entityId).eq('user_id', userId).maybeSingle();
    if (latestError) throw latestError;
    if (latest && Object.entries(patch).every(([key, value]) => latest[key] === value)) {
      return { record: latest, alreadyApplied: true, verified: true, planningImpact: { recomputesOnNextRead: true, persistedScheduleChanged: false } };
    }
    reject('This record changed while the revision was being saved. Refresh it and try again.');
  }
  const { data: verified, error: verifyError } = await table.select('*').eq('id', entityId).eq('user_id', userId).single();
  if (verifyError || !verified) throw verifyError ?? new Error(`${tableName.slice(0, -1)} revision could not be verified.`);
  return { record: verified, alreadyApplied: false, verified: true, planningImpact: { recomputesOnNextRead: true, persistedScheduleChanged: false } };
}

export async function reviseJob(
  userId: string,
  input: { jobId: string; expectedUpdatedAt: string; changes: { name?: string; client?: string | null; locationText?: string | null; lat?: number | null; lng?: number | null; scheduledDate?: string | null } },
  db: DbClient = supabaseAdmin,
) {
  if (!validTimestamp(input.expectedUpdatedAt)) reject('expectedUpdatedAt must be the timestamp returned by dokkit_list_jobs.');
  const changes = input.changes;
  const patch: RevisionPatch = {};
  if (changes.name !== undefined) {
    if (typeof changes.name !== 'string' || !changes.name.trim() || changes.name.length > 200) reject('Job name must contain 1–200 characters.');
    patch.name = changes.name.trim();
  }
  if (changes.client !== undefined) {
    if (changes.client !== null && (typeof changes.client !== 'string' || changes.client.length > 200)) reject('Job client must be at most 200 characters or null.');
    patch.client = changes.client;
  }
  if (changes.locationText !== undefined) {
    if (changes.locationText !== null && (typeof changes.locationText !== 'string' || changes.locationText.length > 500)) reject('Job location must be at most 500 characters or null.');
    patch.location_text = changes.locationText;
  }
  if (changes.lat !== undefined) {
    if (changes.lat !== null && (typeof changes.lat !== 'number' || changes.lat < -90 || changes.lat > 90)) reject('Latitude must be between -90 and 90 or null.');
    patch.lat = changes.lat;
  }
  if (changes.lng !== undefined) {
    if (changes.lng !== null && (typeof changes.lng !== 'number' || changes.lng < -180 || changes.lng > 180)) reject('Longitude must be between -180 and 180 or null.');
    patch.lng = changes.lng;
  }
  if (changes.scheduledDate !== undefined) {
    if (changes.scheduledDate !== null && !validDateValue(changes.scheduledDate)) reject('scheduledDate must be YYYY-MM-DD or null.');
    patch.scheduled_date = changes.scheduledDate;
  }
  if (!Object.keys(patch).length) reject('At least one supported Job field must be revised.');
  return applyVersionedRevision(db, 'jobs', userId, input.jobId, input.expectedUpdatedAt, patch);
}

export async function reviseMeeting(
  userId: string,
  input: { meetingId: string; expectedUpdatedAt: string; changes: { text?: string; kind?: 'appointment' | 'meeting' | 'call' | 'inspection' | 'event' | 'booking' | 'other'; status?: 'scheduled' | 'tentative' | 'completed' | 'cancelled' | 'no_show'; durationMins?: number; startAt?: string | null; plannedDate?: string | null; jobId?: string | null; locationText?: string | null; lat?: number | null; lng?: number | null; notes?: string | null; summary?: string | null } },
  db: DbClient = supabaseAdmin,
) {
  if (!validTimestamp(input.expectedUpdatedAt)) reject('expectedUpdatedAt must be the timestamp returned by dokkit_list_meetings.');
  const changes = input.changes;
  const patch: RevisionPatch = {};
  if (changes.text !== undefined) {
    if (typeof changes.text !== 'string' || !changes.text.trim() || changes.text.length > 300) reject('Meeting title must contain 1–300 characters.');
    patch.text = changes.text.trim();
  }
  if (changes.kind !== undefined) {
    if (!['appointment','meeting','call','inspection','event','booking','other'].includes(changes.kind)) reject('kind must be a supported commitment category.');
    patch.kind = changes.kind;
  }
  if (changes.status !== undefined) {
    if (!['scheduled','tentative','completed','cancelled','no_show'].includes(changes.status)) reject('status must be a supported commitment lifecycle state.');
    patch.status = changes.status;
  }
  if (changes.durationMins !== undefined) {
    if (!Number.isInteger(changes.durationMins) || changes.durationMins < 1 || changes.durationMins > 1440) reject('durationMins must be an integer from 1 to 1440.');
    patch.duration_mins = changes.durationMins;
  }
  if (changes.startAt !== undefined) {
    if (changes.startAt !== null && (!validTimestamp(changes.startAt) || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(changes.startAt))) reject('startAt must be an ISO timestamp with an explicit timezone or null.');
    patch.start_time = changes.startAt;
  }
  if (changes.plannedDate !== undefined) {
    if (changes.plannedDate !== null && !validDateValue(changes.plannedDate)) reject('plannedDate must be a valid YYYY-MM-DD date or null.');
    patch.planned_date = changes.plannedDate;
  }
  if (changes.startAt !== undefined || changes.plannedDate !== undefined || changes.durationMins !== undefined) {
    const { data: current, error: currentError } = await db.from('meetings').select('start_time,planned_date,duration_mins')
      .eq('id', input.meetingId).eq('user_id', userId).maybeSingle();
    if (currentError) throw currentError;
    if (!current) reject('Meeting not found in this workspace.');
    const effectiveStart = 'start_time' in patch ? patch.start_time : current.start_time;
    const effectivePlanned = 'planned_date' in patch ? patch.planned_date : current.planned_date;
    if (!effectiveStart && !effectivePlanned) reject('A meeting needs a date. Supply startTime with timeZone, or plannedDate.');
    if (!effectiveStart && changes.durationMins === undefined) patch.duration_mins = 0;
  }
  if (changes.jobId !== undefined) {
    if (!validateJobLink(changes.jobId)) reject('jobId must be a valid Job id or null.');
    await assertOwnedJob(db, userId, changes.jobId);
    patch.job_id = changes.jobId;
  }
  if (changes.locationText !== undefined) {
    if (changes.locationText !== null && (typeof changes.locationText !== 'string' || changes.locationText.length > 500)) reject('Meeting location must be at most 500 characters or null.');
    patch.location_text = changes.locationText;
  }
  for (const key of ['lat','lng'] as const) if (changes[key] !== undefined) {
    const value = changes[key];
    const bound = key === 'lat' ? 90 : 180;
    if (value !== null && (typeof value !== 'number' || value < -bound || value > bound)) reject(`${key} must be a valid coordinate or null.`);
    patch[key] = value;
  }
  for (const key of ['notes','summary'] as const) if (changes[key] !== undefined) {
    const value = changes[key];
    if (value !== null && (typeof value !== 'string' || value.length > 5000)) reject(`${key} must be at most 5000 characters or null.`);
    patch[key] = value;
  }
  if (!Object.keys(patch).length) reject('At least one supported Meeting field must be revised.');
  return applyVersionedRevision(db, 'meetings', userId, input.meetingId, input.expectedUpdatedAt, patch);
}

export async function reviseTripDay(
  userId: string,
  input: { tripDayId: string; expectedUpdatedAt: string; changes: { date?: string; dayStart?: string; dayEnd?: string; notes?: string | null; baseLocationText?: string | null; baseLat?: number | null; baseLng?: number | null; driveFromBaseMins?: number | null; arrivalTime?: string | null; departureTime?: string | null } },
  db: DbClient = supabaseAdmin,
) {
  if (!validTimestamp(input.expectedUpdatedAt)) reject('expectedUpdatedAt must be the timestamp returned by dokkit_list_travel.');
  const { data: current, error } = await db.from('trip_days').select('*').eq('id', input.tripDayId).maybeSingle();
  if (error) throw error;
  if (!current) reject('Trip day not found.');
  const { data: trip, error: tripError } = await db.from('trips').select('id,start_date,end_date')
    .eq('id', current.trip_id).eq('user_id', userId).maybeSingle();
  if (tripError) throw tripError;
  if (!trip) reject('Trip day does not belong to this workspace.');
  const changes = input.changes;
  const patch: RevisionPatch = {};
  if (changes.date !== undefined) {
    if (!validDateValue(changes.date) || changes.date < trip.start_date || changes.date > trip.end_date) reject('Trip-day date must remain within the parent Trip date range.');
    patch.date = changes.date;
  }
  if (changes.dayStart !== undefined) { if (!validClock(changes.dayStart)) reject('dayStart must be HH:mm.'); patch.day_start = changes.dayStart; }
  if (changes.dayEnd !== undefined) { if (!validClock(changes.dayEnd)) reject('dayEnd must be HH:mm.'); patch.day_end = changes.dayEnd; }
  const dayStart = String(patch.day_start ?? current.day_start).slice(0,5);
  const dayEnd = String(patch.day_end ?? current.day_end).slice(0,5);
  if (dayStart >= dayEnd) reject('Trip-day dayStart must be earlier than dayEnd.');
  if (changes.notes !== undefined) { if (changes.notes !== null && (typeof changes.notes !== 'string' || changes.notes.length > 3000)) reject('Trip-day notes must be at most 3000 characters or null.'); patch.notes = changes.notes; }
  if (changes.baseLocationText !== undefined) { if (changes.baseLocationText !== null && (typeof changes.baseLocationText !== 'string' || changes.baseLocationText.length > 500)) reject('Base location must be at most 500 characters or null.'); patch.base_location_text = changes.baseLocationText; }
  for (const [source,target,bound] of [['baseLat','base_lat',90],['baseLng','base_lng',180]] as const) if (changes[source] !== undefined) {
    const value = changes[source]; if (value !== null && (typeof value !== 'number' || value < -bound || value > bound)) reject(`${source} must be a valid coordinate or null.`); patch[target] = value;
  }
  if (changes.driveFromBaseMins !== undefined) { if (changes.driveFromBaseMins !== null && (!Number.isInteger(changes.driveFromBaseMins) || changes.driveFromBaseMins < 0 || changes.driveFromBaseMins > 1440)) reject('driveFromBaseMins must be 0–1440 or null.'); patch.drive_from_base_mins = changes.driveFromBaseMins; }
  for (const [source,target] of [['arrivalTime','arrival_time'],['departureTime','departure_time']] as const) if (changes[source] !== undefined) {
    const value = changes[source]; if (value !== null && !validClock(value)) reject(`${source} must be HH:mm or null.`); patch[target] = value;
  }
  if (!Object.keys(patch).length) reject('At least one supported Trip-day field must be revised.');
  const sameValues = Object.entries(patch).every(([key,value]) => current[key] === value);
  if (current.updated_at !== input.expectedUpdatedAt) {
    if (sameValues) return { record: current, alreadyApplied: true, verified: true, planningImpact: { recomputesOnNextRead: true, persistedScheduleChanged: false } };
    reject('This Trip day changed since it was read. Refresh it before revising.');
  }
  const { data: saved, error: updateError } = await (db as any).from('trip_days').update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', input.tripDayId).eq('trip_id', trip.id).eq('updated_at', input.expectedUpdatedAt).select('*').maybeSingle();
  if (updateError) throw updateError;
  if (!saved) {
    const { data: latest, error: latestError } = await db.from('trip_days').select('*').eq('id', input.tripDayId).eq('trip_id', trip.id).maybeSingle();
    if (latestError) throw latestError;
    if (latest && revisionValuesMatch(latest, patch)) return { record: latest, alreadyApplied: true, verified: true, planningImpact: { recomputesOnNextRead: true, persistedScheduleChanged: false } };
    reject('This Trip day changed while the revision was being saved. Refresh it and try again.');
  }
  const { data: verified, error: verifyError } = await db.from('trip_days').select('*').eq('id', input.tripDayId).eq('trip_id', trip.id).single();
  if (verifyError || !verified) throw verifyError ?? new Error('Trip-day revision could not be verified.');
  return { record: verified, alreadyApplied: false, verified: true, planningImpact: { recomputesOnNextRead: true, persistedScheduleChanged: false } };
}

export async function reviseTravelActivity(
  userId: string,
  input: { activityId: string; expectedUpdatedAt: string; changes: { text?: string; activityType?: 'stop' | 'drive' | 'flight' | 'other'; estimateMins?: number; driveMinsToNext?: number; locationText?: string | null; orderIndex?: number; status?: 'pending' | 'done'; lat?: number | null; lng?: number | null; timeType?: 'flexible' | 'fixed'; fixedTime?: string | null; stopKind?: 'work' | 'leisure' | 'food' | 'stay' | 'other'; presence?: 'all_day' | 'work_hours' | 'fixed' | 'duration'; jobId?: string | null } },
  db: DbClient = supabaseAdmin,
) {
  if (!validTimestamp(input.expectedUpdatedAt)) reject('expectedUpdatedAt must be the timestamp returned by dokkit_list_travel.');
  const { data: current, error } = await db.from('activities').select('*').eq('id', input.activityId).eq('user_id', userId).maybeSingle();
  if (error) throw error;
  if (!current) reject('Travel activity not found in this workspace.');
  const { data: tripDay, error: dayError } = await db.from('trip_days').select('id,trip_id').eq('id', current.trip_day_id).maybeSingle();
  if (dayError) throw dayError;
  if (!tripDay) reject('Travel activity has no valid Trip day.');
  const { data: trip, error: tripError } = await db.from('trips').select('id').eq('id', tripDay.trip_id).eq('user_id', userId).maybeSingle();
  if (tripError) throw tripError;
  if (!trip) reject('Travel activity does not belong to this workspace.');
  const changes = input.changes;
  const patch: RevisionPatch = {};
  if (changes.text !== undefined) { if (typeof changes.text !== 'string' || !changes.text.trim() || changes.text.length > 500) reject('Activity text must contain 1–500 characters.'); patch.text = changes.text.trim(); }
  if (changes.activityType !== undefined) { if (!['stop','drive','flight','other'].includes(changes.activityType)) reject('Unsupported activityType.'); patch.activity_type = changes.activityType; }
  for (const [source,target] of [['estimateMins','estimate_mins'],['driveMinsToNext','drive_mins_to_next'],['orderIndex','order_index']] as const) if (changes[source] !== undefined) {
    const value = changes[source]; const max = source === 'orderIndex' ? 10000 : 1440; if (!Number.isInteger(value) || value < 0 || value > max) reject(`${source} must be an integer from 0 to ${max}.`); patch[target] = value;
  }
  if (changes.locationText !== undefined) { if (changes.locationText !== null && (typeof changes.locationText !== 'string' || changes.locationText.length > 500)) reject('Activity location must be at most 500 characters or null.'); patch.location_text = changes.locationText; }
  if (changes.status !== undefined) { if (!['pending','done'].includes(changes.status)) reject('Unsupported activity status.'); patch.status = changes.status; }
  for (const key of ['lat','lng'] as const) if (changes[key] !== undefined) {
    const value = changes[key]; const bound = key === 'lat' ? 90 : 180; if (value !== null && (typeof value !== 'number' || value < -bound || value > bound)) reject(`${key} must be a valid coordinate or null.`); patch[key] = value;
  }
  if (changes.timeType !== undefined) { if (!['flexible','fixed'].includes(changes.timeType)) reject('timeType must be flexible or fixed.'); patch.time_type = changes.timeType; }
  if (changes.fixedTime !== undefined) { if (changes.fixedTime !== null && !validClock(changes.fixedTime)) reject('fixedTime must be HH:mm or null.'); patch.fixed_time = changes.fixedTime; }
  if (changes.fixedTime !== undefined && changes.fixedTime !== null && changes.timeType !== 'fixed' && current.time_type !== 'fixed') reject('Set timeType to fixed when assigning fixedTime.');
  if (changes.timeType === 'flexible' && changes.fixedTime !== undefined && changes.fixedTime !== null) reject('A flexible activity cannot have fixedTime.');
  const effectiveTimeType = (patch.time_type ?? current.time_type) as string;
  const effectiveFixedTime = patch.fixed_time !== undefined ? patch.fixed_time : current.fixed_time;
  if (effectiveTimeType === 'fixed' && !effectiveFixedTime) reject('A fixed-time activity requires fixedTime.');
  if (effectiveTimeType === 'flexible') patch.fixed_time = null;
  if (changes.stopKind !== undefined) { if (!['work','leisure','food','stay','other'].includes(changes.stopKind)) reject('Unsupported stopKind.'); patch.stop_kind = changes.stopKind; }
  if (changes.presence !== undefined) { if (!['all_day','work_hours','fixed','duration'].includes(changes.presence)) reject('Unsupported presence.'); patch.presence = changes.presence; }
  if (changes.jobId !== undefined) { if (!validateJobLink(changes.jobId)) reject('jobId must be a valid Job id or null.'); await assertOwnedJob(db, userId, changes.jobId); patch.job_id = changes.jobId; }
  if (!Object.keys(patch).length) reject('At least one supported Travel activity field must be revised.');
  return applyVersionedRevision(db, 'activities', userId, input.activityId, input.expectedUpdatedAt, patch, { column: 'trip_day_id', value: current.trip_day_id });
}

export async function reviseInboxProposal(
  userId: string,
  input: { batchId: string; proposalId: string; expectedUpdatedAt: string; changes: InboxChanges },
  db: DbClient = supabaseAdmin,
) {
  const changes = { ...input.changes };
  if (changes.summary !== undefined) {
    if (typeof changes.summary !== 'string' || !changes.summary.trim()) reject('Task title cannot be empty.');
    if (changes.summary.length > 500) reject('Task title is too long.');
    changes.summary = changes.summary.trim();
  }
  if (changes.info !== undefined) {
    if (typeof changes.info !== 'string') reject('Notes must be text.');
    if (changes.info.length > 20000) reject('Notes are too long.');
    changes.info = changes.info;
  }
  if (changes.surfaceDate !== undefined && changes.surfaceDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(changes.surfaceDate))) reject('Day must use YYYY-MM-DD.');
  if (changes.dueDate !== undefined && changes.dueDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(changes.dueDate))) reject('Day must use YYYY-MM-DD.');
  if (changes.intendedTime !== undefined && changes.intendedTime !== null && !/^\d{2}:\d{2}$/.test(String(changes.intendedTime))) reject('Time must use HH:MM.');
  if (changes.estimateMins !== undefined && changes.estimateMins !== null && (!Number.isFinite(Number(changes.estimateMins)) || Number(changes.estimateMins) < 0 || Number(changes.estimateMins) > 1440)) reject('Minutes must be between 0 and 1440.');
  if (changes.locationText !== undefined && changes.locationText !== null) {
    if (typeof changes.locationText !== 'string') reject('Place must be text.');
    if (changes.locationText.length > 500) reject('Place is too long.');
  }
  if (typeof changes.jobId === 'string') {
    const { data, error } = await db.from('jobs').select('id').eq('id', changes.jobId).eq('user_id', userId).maybeSingle();
    if (error) throw error;
    if (!data) reject('jobId does not belong to this workspace.');
  }
  if (typeof changes.existingTaskId === 'string') {
    const { data, error } = await db.from('tasks').select('id').eq('id', changes.existingTaskId)
      .eq('user_id', userId).not('status', 'in', '(done,completed,closed)').maybeSingle();
    if (error) throw error;
    if (!data) reject('existingTaskId is not an open task in this Dokkit workspace.');
  }

  const batch = await loadEditableBatch(db, userId, input.batchId);
  if (batch.updated_at !== input.expectedUpdatedAt) reject('This Incoming batch changed since it was read. Refresh it before revising.');
  let found = false;
  const proposals = (batch.proposals as CaptureProposalItem[]).map((proposal) => {
    if (proposal.proposalId !== input.proposalId) return { ...proposal, approvalSelected: false };
    found = true;
    if (proposal.status === 'created' || proposal.status === 'excluded') return { ...proposal, approvalSelected: false };
    const revised = { ...proposal, ...changes, status: 'pending' as const, error: null, approvalSelected: false } as CaptureProposalItem;
    if (typeof changes.existingTaskId === 'string') revised.operation = 'update';
    return revised;
  });
  if (!found) reject('proposalId does not belong to this batch.');
  if (proposals.find((proposal) => proposal.proposalId === input.proposalId)?.status !== 'pending') {
    reject('Created or dismissed proposals cannot be revised.');
  }

  const { data: saved, error } = await db.from('integration_proposals')
    .update({ proposals, status: 'needs_review', approved_at: null, updated_at: new Date().toISOString() })
    .eq('id', input.batchId).eq('user_id', userId).eq('status', batch.status).eq('updated_at', input.expectedUpdatedAt)
    .select('id').maybeSingle();
  if (error) throw error;
  if (!saved) reject('The batch changed while it was being revised. Refresh the Inbox.');
  const { data: verified, error: verifyError } = await db.from('integration_proposals')
    .select('id,status,proposals,approved_at').eq('id', input.batchId).eq('user_id', userId).single();
  if (verifyError || !verified) throw verifyError ?? new Error('Incoming revision could not be verified.');
  return { revised: true, batchId: saved.id, proposalId: input.proposalId, status: verified.status, batch: verified };
}

export async function dismissInboxProposals(
  userId: string,
  input: { batchId: string; proposalIds: string[]; expectedUpdatedAt: string },
  db: DbClient = supabaseAdmin,
) {
  const batch = await loadEditableBatch(db, userId, input.batchId);
  if (batch.updated_at !== input.expectedUpdatedAt) reject('This Incoming batch changed since it was read. Refresh it before dismissing.');
  const ids = new Set(input.proposalIds);
  const current = batch.proposals as CaptureProposalItem[];
  const known = new Set(current.map((proposal) => proposal.proposalId));
  if ([...ids].some((id) => !known.has(id))) reject('A proposalId does not belong to this batch.');
  const dismissedCount = current.filter((proposal) => ids.has(proposal.proposalId) && proposal.status !== 'created' && proposal.status !== 'excluded').length;
  const proposals = current.map((proposal) => ids.has(proposal.proposalId) && proposal.status !== 'created'
    ? { ...proposal, selected: false, approvalSelected: false, status: 'excluded' as const }
    : { ...proposal, approvalSelected: false });
  const remaining = proposals.some((proposal) => proposal.status !== 'created' && proposal.status !== 'excluded');
  const { data: saved, error } = await db.from('integration_proposals')
    .update({ proposals, status: remaining ? 'needs_review' : 'cancelled', approved_at: null, updated_at: new Date().toISOString() })
    .eq('id', input.batchId).eq('user_id', userId).eq('status', batch.status).eq('updated_at', input.expectedUpdatedAt)
    .select('id').maybeSingle();
  if (error) throw error;
  if (!saved) reject('The batch changed before dismissal. Refresh the Inbox.');
  const { data: verified, error: verifyError } = await db.from('integration_proposals')
    .select('id,status,proposals,approved_at').eq('id', input.batchId).eq('user_id', userId).single();
  if (verifyError || !verified) throw verifyError ?? new Error('Incoming dismissal could not be verified.');
  return { dismissed: true, batchId: saved.id, dismissedCount, status: verified.status, batch: verified };
}

export async function approveInboxProposals(
  userId: string,
  input: { batchId: string; proposalIds: string[]; expectedUpdatedAt: string },
  db: DbClient = supabaseAdmin,
) {
  const batch = await loadEditableBatch(db, userId, input.batchId, ['needs_review', 'approved', 'committed']);
  const ids = new Set(input.proposalIds);
  const current = batch.proposals as CaptureProposalItem[];
  const known = new Map(current.map((proposal) => [proposal.proposalId, proposal]));
  if ([...ids].some((id) => !known.has(id))) reject('A proposalId does not belong to this batch.');

  // A completed approval can be retried after the MCP response was lost. It
  // is safe to replay only when every requested proposal is already created.
  if (batch.status === 'committed') {
    const hasApprovalFingerprint = current.some((proposal) => proposal.approvalSelected !== undefined);
    const approvedIds = current.filter((proposal) => proposal.approvalSelected === true).map((proposal) => proposal.proposalId);
    if (![...ids].every((id) => known.get(id)?.status === 'created') ||
        (hasApprovalFingerprint && (ids.size !== approvedIds.length || [...ids].some((id) => !approvedIds.includes(id))))) {
      reject('This Incoming batch is already committed; the requested proposals were not all part of that commit.');
    }
    return { batchId: batch.id, batch, alreadyApproved: true, alreadyCommitted: true };
  }

  // Approval changes the batch updated_at before the task commit begins. If a
  // response is lost in that gap, accept a retry only when the exact same
  // proposal selection is still recorded on the approved batch.
  if (batch.status === 'approved') {
    const hasApprovalFingerprint = current.some((proposal) => proposal.approvalSelected !== undefined);
    const selectedIds = current.filter((proposal) => hasApprovalFingerprint
      ? proposal.approvalSelected === true
      : proposal.selected === true
    ).map((proposal) => proposal.proposalId);
    if (ids.size !== selectedIds.length || [...ids].some((id) => !selectedIds.includes(id))) {
      reject('This Incoming batch is already approved with a different selection. Refresh it before continuing.');
    }
    return { batchId: batch.id, batch, alreadyApproved: true, alreadyCommitted: false };
  }

  if (batch.updated_at !== input.expectedUpdatedAt) reject('This Incoming batch changed since it was read. Refresh it before approving.');
  const blocked = [...ids].some((id) => {
    const proposal = known.get(id);
    return proposal?.blocked || proposal?.status === 'excluded' || proposal?.status === 'created';
  });
  if (blocked) reject('Blocked, dismissed or already-created proposals cannot be approved. Revise or select eligible proposals.');
  const proposals = current.map((proposal) => {
    const selected = proposal.status !== 'excluded' && ids.has(proposal.proposalId);
    return { ...proposal, selected, approvalSelected: selected };
  });
  const { data: saved, error } = await db.from('integration_proposals')
    .update({ proposals, status: 'approved', approved_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', input.batchId).eq('user_id', userId).eq('status', batch.status).eq('updated_at', input.expectedUpdatedAt)
    .select('id').maybeSingle();
  if (error) throw error;
  if (!saved) reject('The batch changed before approval. Refresh the Inbox and try again.');
  const { data: verified, error: verifyError } = await db.from('integration_proposals')
    .select('id,status,proposals,approved_at').eq('id', input.batchId).eq('user_id', userId).single();
  if (verifyError || !verified) throw verifyError ?? new Error('Incoming approval could not be verified.');
  return { batchId: saved.id, batch: verified, alreadyApproved: false, alreadyCommitted: false };
}


export type TaskLifecycleAction = 'start' | 'stop' | 'complete';

/**
 * All task timer/completion transitions run through one transactional database
 * function. It serializes per-user writes, enforces one active task, persists an
 * idempotency receipt, and returns a read-back record.
 */
export async function applyTaskLifecycle(
  userId: string,
  input: { taskId: string; requestId: string; expectedUpdatedAt: string; action: TaskLifecycleAction },
  db: DbClient = supabaseAdmin,
) {
  const { data: task, error: taskError } = await db.from('tasks').select('*')
    .eq('id', input.taskId).eq('user_id', userId).maybeSingle();
  if (taskError) throw taskError;
  if (!task) reject('Task not found in this workspace.');
  if (!validTimestamp(input.expectedUpdatedAt)) reject('expectedUpdatedAt must be copied from the task updated_at value.');
  // The transactional RPC checks the token after its idempotency receipt lookup:
  // successful retries must replay even though the first write advanced updated_at.

  const now = new Date().toISOString();
  let actualMins: number | null = null;
  let learning: { trainMins: number | null; source: string; durationTrainingBlocked: boolean } | null = null;

  if (input.action === 'complete' && task.status !== 'done') {
    if (!['pending', 'active'].includes(task.status)) reject('Only an open task can be completed.');
    if (task.status === 'active' && !task.started_at) reject('Active task has no start time; refresh before completing.');
    const liveMins = task.status === 'active' && task.started_at
      ? Math.max(0, (new Date(now).getTime() - new Date(task.started_at).getTime()) / 60000)
      : 0;
    const measuredMins = Math.round(Number(task.logged_mins ?? 0) + liveMins);
    // A never-started task has no measured time. Never invent one from hints.
    if (measuredMins > 0 && !isStarterTask(task)) {
      const [{ history, clusters }, { count: subtaskCount, error: subtaskError }] = await Promise.all([
        fetchDurationMemory(db, userId),
        db.from('subtasks').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('task_id', input.taskId),
      ]);
      if (subtaskError) throw subtaskError;
      const loop = closeCompletionLoop({
        userId,
        taskId: input.taskId,
        taskText: task.text,
        estimateMins: Number(task.estimate_mins ?? 0),
        measuredMins,
        history,
        clusters,
        outcomeKind: 'done',
        realityOutcome: 'done',
        startedAt: task.started_at ?? null,
        completedAt: now,
        activeMinutes: measuredMins > 0 ? measuredMins : null,
        hints: {
          estimateMins: Number(task.estimate_mins ?? 0),
          loggedMins: measuredMins,
          jobId: task.job_id,
          dueToday: task.due_today,
          intendedTime: task.intended_time,
          createdAt: task.created_at,
          completedAt: now,
          surfaceDate: task.surface_date,
          subtaskCount: subtaskCount ?? 0,
        },
      });
      actualMins = loop.actualForDb > 0 ? Math.round(loop.actualForDb) : null;
      learning = {
        trainMins: loop.trainMins,
        source: loop.source,
        durationTrainingBlocked: Boolean(loop.durationTrainingBlocked),
      };
    } else {
      // Starter examples and unmeasured completions never train duration.
      actualMins = null;
      learning = { trainMins: null, source: 'none', durationTrainingBlocked: !isStarterTask(task) };
    }
  }

  const { data: transition, error: transitionError } = await db.rpc('dokkit_task_lifecycle', {
    p_user_id: userId,
    p_task_id: input.taskId,
    p_action: input.action,
    p_request_id: input.requestId,
    p_now: now,
    p_expected_updated_at: input.expectedUpdatedAt,
    p_expected_status: task.status,
    p_expected_started_at: task.started_at ?? null,
    p_actual_mins: input.action === 'complete' ? actualMins : null,
  });
  if (transitionError) {
    if (['40001', '23514', '22023', 'P0002', '23505'].includes(transitionError.code ?? '')) {
      reject(transitionError.message);
    }
    throw transitionError;
  }

  const { data: persisted, error: readBackError } = await db.from('tasks').select('*')
    .eq('id', input.taskId).eq('user_id', userId).single();
  if (readBackError || !persisted) throw readBackError ?? new Error('Task lifecycle write could not be verified.');

  const result = (transition ?? {}) as { alreadyApplied?: boolean; requestReplay?: boolean; measuredMins?: number | null };
  let contextReleased = false;
  let contextReleaseWarning: string | undefined;
  if (input.action === 'complete') {
    try {
      const { data: settings, error: settingsError } = await db.from('user_settings')
        .select('engine_working_memory,engine_active_request').eq('user_id', userId).maybeSingle();
      if (settingsError) throw settingsError;
      const activeRequest = isEngineRequest(settings?.engine_active_request) ? settings.engine_active_request : null;
      const workingMemory = isWorkingMemorySnapshot(settings?.engine_working_memory)
        ? settings.engine_working_memory
        : emptyWorkingMemory();
      const released = releaseCompletedTaskContext(input.taskId, activeRequest, workingMemory);
      if (released.cleared) {
        const { error: saveError } = await db.from('user_settings').upsert({
          user_id: userId,
          engine_working_memory: released.workingMemory,
          engine_active_request: null,
        }, { onConflict: 'user_id' });
        if (saveError) throw saveError;
        contextReleased = true;
      }
    } catch (error) {
      contextReleaseWarning = error instanceof Error ? error.message : 'Engine context could not be refreshed.';
    }
  }
  return {
    action: input.action,
    task: persisted,
    alreadyApplied: Boolean(result.alreadyApplied),
    requestReplay: Boolean(result.requestReplay),
    measuredMins: result.measuredMins ?? null,
    learning: input.action === 'complete' ? learning : undefined,
    contextReleased: input.action === 'complete' ? contextReleased : undefined,
    contextReleaseWarning,
    planningImpact: { recomputesOnNextRead: true, persistedScheduleChanged: false },
    verified: true,
  };
}
