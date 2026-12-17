/**
 * Job and meeting recovery.
 *
 * Both families now have the same shape as tasks and travel: a write tries the
 * server, a retryable failure lands in the durable queue, and a registered
 * handler replays it with a stable row id.
 */

import { supabase } from '@/lib/supabaseClient';
import { authedFetch } from '@/lib/authedFetch';
import { isOnline } from './network';
import { registerSyncHandler } from './syncWorker';
import { commitWithRecovery, newRecordId, type MutationResult } from './recovery';

export type JobCommencementFields = {
  name: string;
  client: string;
  locationText: string;
  lat: number | null;
  lng: number | null;
  scheduledDate: string | null;
};

function jobRow(userId: string, id: string, fields: JobCommencementFields): Record<string, unknown> {
  return {
    id,
    user_id: userId,
    name: fields.name,
    client: fields.client || null,
    location_text: fields.locationText || null,
    lat: fields.lat,
    lng: fields.lng,
    scheduled_date: fields.scheduledDate,
  };
}

export async function commitJobCreate(input: {
  userId: string;
  fields: JobCommencementFields;
  id?: string;
}): Promise<MutationResult<{ id: string }>> {
  const id = input.id || newRecordId();
  const payload = jobRow(input.userId, id, input.fields);
  const result = await commitWithRecovery({
    userId: input.userId,
    entity: 'job',
    action: 'upsert',
    entityId: id,
    payload: {
      ...payload,
      // The list reads a job before its first fetch reaches the server.
      name: input.fields.name,
    },
    send: async () => {
      const { error } = await supabase.from('jobs').upsert(payload, { onConflict: 'id' });
      if (error) throw error;
      return { id };
    },
  });
  if (result.state === 'queued') return { ...result, data: { id } };
  return result;
}

export function registerJobSyncHandler(): void {
  registerSyncHandler('job', async (op) => {
    if (!isOnline()) throw new Error('Offline');
    const payload: Record<string, unknown> = { ...op.payload, user_id: op.userId };
    const id = String(payload.id || op.entityId || '');
    if (!id) throw new Error('Job mutation missing id');
    if (op.action === 'upsert') {
      const { error } = await supabase.from('jobs').upsert(payload, { onConflict: 'id' });
      if (error) throw error;
      return;
    }
    if (op.action === 'update') {
      delete payload.id;
      const { error } = await supabase.from('jobs').update(payload).eq('id', id).eq('user_id', op.userId);
      if (error) throw error;
      return;
    }
    if (op.action === 'delete') {
      const { error } = await supabase.from('jobs').delete().eq('id', id).eq('user_id', op.userId);
      if (error) throw error;
    }
  });
}

export { queuedJobs } from './entityQueue';

export type MeetingCreateFields = {
  text: string;
  kind?: string | null;
  durationMins: number;
  startTime: string | null;
  plannedDate?: string | null;
  tripId?: string | null;
  jobId: string | null;
  locationText?: string | null;
  lat?: number | null;
  lng?: number | null;
  notes?: string | null;
  details?: Record<string, unknown> | null;
  participants?: string[];
};

function meetingRow(
  userId: string,
  id: string,
  fields: MeetingCreateFields
): Record<string, unknown> {
  return {
    id,
    user_id: userId,
    text: fields.text,
    kind: fields.kind ?? null,
    duration_mins: fields.durationMins,
    start_time: fields.startTime,
    planned_date: fields.plannedDate ?? null,
    trip_id: fields.tripId ?? null,
    status: fields.startTime ? 'scheduled' : 'planned',
    job_id: fields.jobId,
    location_text: fields.locationText ?? null,
    lat: fields.lat ?? null,
    lng: fields.lng ?? null,
    notes: fields.notes ?? null,
    details: fields.details ?? {},
    source: 'manual',
  };
}

export async function commitMeetingCreate(input: {
  userId: string;
  fields: MeetingCreateFields;
}): Promise<MutationResult<{ id: string }>> {
  const id = newRecordId();
  const payload = meetingRow(input.userId, id, input.fields);
  const result = await commitWithRecovery({
    userId: input.userId,
    entity: 'meeting',
    action: 'upsert',
    entityId: id,
    payload,
    // The route owns entitlement checks and defaults; the queued row is the
    // same row the handler replays when the route cannot be reached.
    send: async () => {
      const json = await authedFetch('/api/meetings', {
        text: input.fields.text,
        kind: input.fields.kind,
        durationMins: input.fields.durationMins,
        startTime: input.fields.startTime,
        plannedDate: input.fields.plannedDate ?? null,
        tripId: input.fields.tripId ?? null,
        jobId: input.fields.jobId,
        locationText: input.fields.locationText,
        lat: input.fields.lat,
        lng: input.fields.lng,
        notes: input.fields.notes ?? null,
        details: input.fields.details ?? {},
        participants: input.fields.participants ?? [],
      });
      if (!json?.id) {
        const error = new Error(String(json?.error || 'Could not record the meeting'));
        (error as Error & { status?: number }).status =
          json?.error === 'Meetings requires a Dokkit plan' ? 403 : 500;
        throw error;
      }
      return { id: String(json.id) };
    },
  });
  if (result.state === 'queued') return { ...result, data: { id } };
  return result;
}

export function registerMeetingSyncHandler(): void {
  registerSyncHandler('meeting', async (op) => {
    if (!isOnline()) throw new Error('Offline');
    const payload: Record<string, unknown> = { ...op.payload, user_id: op.userId };
    const id = String(payload.id || op.entityId || '');
    if (!id) throw new Error('Meeting mutation missing id');
    if (op.action === 'upsert') {
      const { error } = await supabase.from('meetings').upsert(payload, { onConflict: 'id' });
      if (error) throw error;
      return;
    }
    if (op.action === 'update') {
      delete payload.id;
      const { error } = await supabase.from('meetings').update(payload).eq('id', id).eq('user_id', op.userId);
      if (error) throw error;
      return;
    }
    if (op.action === 'delete') {
      const { error } = await supabase.from('meetings').delete().eq('id', id).eq('user_id', op.userId);
      if (error) throw error;
    }
  });
}

export { meetingRow, jobRow };
