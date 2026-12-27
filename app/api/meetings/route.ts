import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { assertCanUseMeetings } from '@/lib/billing/serverEntitlements';
import type { CommitmentKind, CommitmentStatus } from '@/lib/meetingTypes';
import { normalizeCommitmentDetails } from '@/lib/meetings/commitmentDetails';
import { findTripMention } from '@/lib/trips/matchTrip';

export const runtime = 'nodejs';

type CreateBody = {
  text?: string;
  kind?: CommitmentKind;
  status?: CommitmentStatus;
  durationMins?: number;
  startTime?: string | null;
  plannedDate?: string | null;
  tripId?: string | null;
  jobId?: string | null;
  locationText?: string | null;
  lat?: number | null;
  lng?: number | null;
  notes?: string | null;
  details?: unknown;
  participants?: string[];
  requestId?: string;
};

async function attachMissingParticipants(userId: string, meetingId: string, participants: string[], verifyExisting = false) {
  if (!participants.length && !verifyExisting) return {};
  const { data: existingRows, error: lookupError } = await supabaseAdmin.from('meeting_participants')
    .select('name').eq('user_id', userId).eq('meeting_id', meetingId);
  if (lookupError) return { warning: 'The meeting was saved, but attendees could not be verified.' };
  const existing = new Set((existingRows ?? []).map((row) => row.name));
  if ([...existing].some((name) => !participants.includes(name))) {
    return { conflict: true as const };
  }
  const missing = participants.filter((name) => !existing.has(name));
  if (!missing.length) return {};
  const { error: insertError } = await supabaseAdmin.from('meeting_participants').insert(
    missing.map((name) => ({ user_id: userId, meeting_id: meetingId, name })),
  );
  if (insertError) return { warning: 'The meeting was saved, but one or more attendees could not be attached.' };
  return {};
}

/**
 * Create a meeting — entitlement enforced server-side (not only UI).
 */
export async function POST(req: NextRequest) {
  const machineAuth = await authenticateClaudeRequest(req, 'meetings:manage');
  const auth = machineAuth.ok ? { ok: true as const, userId: machineAuth.userId } : await verifyUser(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const gate = await assertCanUseMeetings(auth.userId);
  if (!gate.ok) {
    return NextResponse.json({ error: gate.error }, { status: gate.status });
  }

  let body: CreateBody = {};
  try {
    body = (await req.json()) as CreateBody;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const text = (body.text || '').trim();
  const validKinds: CommitmentKind[] = ['appointment', 'meeting', 'call', 'inspection', 'event', 'booking', 'other'];
  const validStatuses: CommitmentStatus[] = ['scheduled', 'tentative', 'completed', 'cancelled', 'no_show'];
  const kind = body.kind ?? 'meeting';
  const status = body.status ?? 'scheduled';
  if (!validKinds.includes(kind)) return NextResponse.json({ error: 'kind must be a supported commitment category.' }, { status: 400 });
  if (!validStatuses.includes(status)) return NextResponse.json({ error: 'status must be a supported commitment lifecycle state.' }, { status: 400 });
  if (machineAuth.ok && (!body.requestId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId))) return NextResponse.json({ error: 'A stable UUID requestId is required for Claude meeting creation.' }, { status: 400 });
  if (!text) {
    return NextResponse.json({ error: 'Meeting text is required' }, { status: 400 });
  }

  const plannedDate = body.plannedDate ?? null;
  const dayOnly = body.startTime == null && plannedDate != null;
  const durationMins =
    body.durationMins === undefined && dayOnly
      ? 0
      : typeof body.durationMins === 'number' && Number.isFinite(body.durationMins) && body.durationMins > 0 && body.durationMins <= 1440
        ? Math.round(body.durationMins)
        : 60;
  if (plannedDate !== null && (typeof plannedDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(plannedDate) || Number.isNaN(Date.parse(`${plannedDate}T00:00:00Z`)))) {
    return NextResponse.json({ error: 'plannedDate must be a YYYY-MM-DD date or null.' }, { status: 400 });
  }
  const checkedDetails = body.details === undefined ? { ok: true as const, value: {} } : normalizeCommitmentDetails(body.details);
  if (!checkedDetails.ok) return NextResponse.json({ error: checkedDetails.error }, { status: 400 });
  if (body.jobId) {
    const { data: job, error: jobError } = await supabaseAdmin.from('jobs').select('id').eq('id', body.jobId).eq('user_id', auth.userId).maybeSingle();
    if (jobError) return NextResponse.json({ error: 'Could not verify the linked job.' }, { status: 503 });
    if (!job) return NextResponse.json({ error: 'jobId does not belong to this workspace.' }, { status: 400 });
  }
  if (body.startTime != null && (typeof body.startTime !== 'string' || Number.isNaN(Date.parse(body.startTime)))) {
    return NextResponse.json({ error: 'startTime must be a valid date-time or null.' }, { status: 400 });
  }
  if (body.startTime == null && plannedDate == null && machineAuth.ok) {
    return NextResponse.json({ error: 'A meeting needs a date. Supply startTime or plannedDate.' }, { status: 400 });
  }
  if (body.tripId != null && typeof body.tripId !== 'string') {
    return NextResponse.json({ error: 'tripId must be a trip id or null.' }, { status: 400 });
  }
  let tripId: string | null = null;
  if (body.tripId) {
    const { data: trip, error: tripError } = await supabaseAdmin.from('trips')
      .select('id, name, start_date, end_date')
      .eq('id', body.tripId).eq('user_id', auth.userId).maybeSingle();
    if (tripError) return NextResponse.json({ error: 'Could not verify the linked trip.' }, { status: 503 });
    if (!trip) return NextResponse.json({ error: 'tripId does not belong to this workspace.' }, { status: 400 });
    tripId = String(trip.id);
  } else {
    // Never block capture if trip lookup fails; matching is a quiet enrichment.
    try {
      const { data: tripRows, error: tripError } = await supabaseAdmin.from('trips')
        .select('id, name, start_date, end_date')
        .eq('user_id', auth.userId);
      if (!tripError && Array.isArray(tripRows)) {
        const matched = findTripMention(text, tripRows as Array<{ id: string; name: string; start_date?: string | null; end_date?: string | null }>);
        tripId = matched?.id ?? null;
      }
    } catch {
      tripId = null;
    }
  }
  const participants = Array.isArray(body.participants)
    ? [...new Set(body.participants.filter((name): name is string => typeof name === 'string').map((name) => name.trim()).filter(Boolean))].slice(0, 30)
    : [];
  const sameInstant = (left: string | null | undefined, right: string | null | undefined) => {
    if (left == null || right == null) return (left ?? null) === (right ?? null);
    const leftTime = Date.parse(left);
    const rightTime = Date.parse(right);
    return Number.isFinite(leftTime) && Number.isFinite(rightTime) ? leftTime === rightTime : left === right;
  };
  const matchesRequest = (existing: { text: string; kind?: string; status?: string; duration_mins: number | null; start_time: string | null; planned_date?: string | null; trip_id?: string | null; job_id: string | null; location_text: string | null; lat: number | null; lng: number | null; notes: string | null }) =>
    existing.text === text &&
    (existing.kind ?? 'meeting') === kind &&
    (existing.status ?? 'scheduled') === status &&
    existing.duration_mins === durationMins &&
    sameInstant(existing.start_time, body.startTime ?? null) &&
    (existing.planned_date ?? null) === plannedDate &&
    (existing.trip_id ?? null) === tripId &&
    existing.job_id === (body.jobId ?? null) &&
    existing.location_text === (body.locationText ?? null) &&
    existing.lat === (body.lat ?? null) &&
    existing.lng === (body.lng ?? null) &&
    existing.notes === (body.notes ?? null);
  const recoverExisting = async (existing: { id: string } & Parameters<typeof matchesRequest>[0]) => {
    if (!matchesRequest(existing)) return NextResponse.json({ error: 'This requestId was already used for different meeting details.' }, { status: 409 });
    const attendeeResult = await attachMissingParticipants(auth.userId, existing.id, participants, true);
    if ('conflict' in attendeeResult && attendeeResult.conflict) return NextResponse.json({ error: 'This requestId was already used with a different attendee list.' }, { status: 409 });
    return NextResponse.json({ id: existing.id, alreadyExisted: true, ...attendeeResult }, { status: 200 });
  };
  if (machineAuth.ok && body.requestId) {
    const { data: existing, error: lookupError } = await supabaseAdmin.from('meetings').select('id,text,kind,status,duration_mins,start_time,planned_date,trip_id,job_id,location_text,lat,lng,notes').eq('user_id', auth.userId).eq('integration_request_id', body.requestId).maybeSingle();
    if (lookupError) return NextResponse.json({ error: 'Could not check the existing meeting request.' }, { status: 503 });
    if (existing) return recoverExisting(existing);
    // A fresh requestId with identical details must not create a duplicate MCP
    // meeting. Only machine-created meetings are considered; owner records are never merged.
    const { data: candidates, error: duplicateError } = await supabaseAdmin.from('meetings')
      .select('id,text,kind,status,duration_mins,start_time,planned_date,trip_id,job_id,location_text,lat,lng,notes')
      .eq('user_id', auth.userId).eq('source', 'claude').eq('text', text).order('created_at', { ascending: false }).limit(25);
    if (duplicateError) return NextResponse.json({ error: 'Could not check for an identical meeting.' }, { status: 503 });
    const duplicate = (candidates ?? []).find((candidate) => matchesRequest(candidate as never));
    if (duplicate) {
      const attendeeResult = await attachMissingParticipants(auth.userId, duplicate.id, participants, true);
      if (!('conflict' in attendeeResult && attendeeResult.conflict)) return NextResponse.json({ id: duplicate.id, alreadyExisted: true, deduplicated: true, ...attendeeResult }, { status: 200 });
    }
  }
  // An indistinguishable undated call is already waiting on Today. Reuse it
  // instead of creating the same call twice (same kind and normalised title).
  if (!machineAuth.ok && body.startTime == null && plannedDate == null && kind === 'call') {
    const normalizeTitle = (value: string) =>
      value.normalize('NFKC').toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const { data: existingCalls, error: duplicateError } = await supabaseAdmin
      .from('meetings')
      .select('id,text,kind,status,duration_mins,start_time,planned_date,trip_id,job_id,location_text,lat,lng,notes,details,updated_at')
      .eq('user_id', auth.userId)
      .eq('kind', 'call')
      .is('start_time', null)
      .is('planned_date', null)
      .order('created_at', { ascending: false })
      .limit(50);
    if (duplicateError) return NextResponse.json({ error: 'Could not check for an identical call.' }, { status: 503 });
    const duplicate = (existingCalls ?? []).find((candidate) =>
      !['cancelled', 'completed', 'no_show'].includes(String(candidate.status ?? 'scheduled')) &&
      normalizeTitle(String(candidate.text ?? '')) === normalizeTitle(text)
    );
    if (duplicate) {
      const attendeeResult = await attachMissingParticipants(auth.userId, duplicate.id, participants);
      if ('conflict' in attendeeResult && attendeeResult.conflict) {
        return NextResponse.json({ ...duplicate, id: duplicate.id, alreadyExisted: true, deduplicated: true, warning: 'The call was already saved, but attendee state needs review.' }, { status: 200 });
      }
      return NextResponse.json({ ...duplicate, id: duplicate.id, alreadyExisted: true, deduplicated: true, ...attendeeResult }, { status: 200 });
    }
  }
  if (body.lat != null && (typeof body.lat !== 'number' || !Number.isFinite(body.lat) || Math.abs(body.lat) > 90)) return NextResponse.json({ error: 'lat must be between -90 and 90.' }, { status: 400 });
  if (body.lng != null && (typeof body.lng !== 'number' || !Number.isFinite(body.lng) || Math.abs(body.lng) > 180)) return NextResponse.json({ error: 'lng must be between -180 and 180.' }, { status: 400 });

  // Refuse a timed meeting that overlaps an existing live meeting, and name the
  // conflicting commitment so the caller can choose another time.
  if (body.startTime != null && durationMins > 0 && !['cancelled', 'completed', 'no_show'].includes(status)) {
    const newStart = Date.parse(body.startTime);
    const newEnd = newStart + durationMins * 60000;
    if (Number.isFinite(newStart)) {
      const overlapBase = supabaseAdmin.from('meetings').select('id,text,status,start_time,duration_mins') as any;
      const overlapQuery = typeof overlapBase?.eq === 'function' ? overlapBase.eq('user_id', auth.userId) : overlapBase;
      const { data: existingMeetings, error: overlapError } = await overlapQuery;
      if (!overlapError && Array.isArray(existingMeetings)) {
        const overlaps = existingMeetings.filter((item: any) => {
          if (['cancelled', 'completed', 'no_show'].includes(String(item.status ?? 'scheduled'))) return false;
          if (typeof item.start_time !== 'string') return false;
          const start = Date.parse(item.start_time);
          if (!Number.isFinite(start)) return false;
          const mins = Number.isFinite(Number(item.duration_mins)) && Number(item.duration_mins) > 0 ? Number(item.duration_mins) : 60;
          return start < newEnd && start + mins * 60000 > newStart;
        }).map((item: any) => ({ id: item.id, title: item.text ?? 'Meeting', startAt: item.start_time }));
        if (overlaps.length > 0) {
          return NextResponse.json({
            error: `This time overlaps ${overlaps.map((item) => `"${item.title}"`).join(', ')}. Choose another time.`,
            field: 'startTime',
            overlaps,
          }, { status: 409 });
        }
      }
    }
  }

  const { data, error } = await supabaseAdmin
    .from('meetings')
    .insert({
      user_id: auth.userId,
      text,
      kind,
      status,
      duration_mins: durationMins as number,
      start_time: body.startTime ?? null,
      planned_date: plannedDate,
      trip_id: tripId,
      source: machineAuth.ok ? 'claude' : 'manual',
      integration_request_id: machineAuth.ok ? body.requestId ?? null : null,
      job_id: body.jobId ?? null,
      location_text: body.locationText ?? null,
      lat: body.lat ?? null,
      lng: body.lng ?? null,
      notes: body.notes ?? null,
      details: checkedDetails.value,
    })
    .select('*')
    .single();

  if (error?.code === '23505' && machineAuth.ok && body.requestId) {
    // Recover the winning insert when two copies of the same MCP request race.
    const { data: existing, error: retryLookupError } = await supabaseAdmin.from('meetings')
      .select('id,text,kind,status,duration_mins,start_time,planned_date,trip_id,job_id,location_text,lat,lng,notes')
      .eq('user_id', auth.userId).eq('integration_request_id', body.requestId).maybeSingle();
    if (retryLookupError) return NextResponse.json({ error: 'The meeting request may have been saved, but its result could not be verified.' }, { status: 503 });
    if (existing) return recoverExisting(existing);
  }
  if (error || !data) {
    console.error('[api/meetings] insert', error);
    return NextResponse.json(
      { error: "Couldn't record the meeting" },
      { status: 500 }
    );
  }

  const attendeeResult = await attachMissingParticipants(auth.userId, data.id, participants);
  if ('conflict' in attendeeResult && attendeeResult.conflict) {
    return NextResponse.json({ ...data, id: data.id, warning: 'The meeting was saved, but attendee state needs review.' }, { status: 201 });
  }
  return NextResponse.json({ ...data, id: data.id, alreadyExisted: false, ...attendeeResult });
}

