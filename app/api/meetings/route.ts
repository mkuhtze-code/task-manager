import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { assertCanUseMeetings } from '@/lib/billing/serverEntitlements';
import type { CommitmentKind, CommitmentStatus } from '@/lib/meetingTypes';

export const runtime = 'nodejs';

type CreateBody = {
  text?: string;
  kind?: CommitmentKind;
  status?: CommitmentStatus;
  durationMins?: number;
  startTime?: string | null;
  jobId?: string | null;
  locationText?: string | null;
  joinUrl?: string | null;
  joinLink?: string | null;
  briefDelivery?: string | null;
  lat?: number | null;
  lng?: number | null;
  notes?: string | null;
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

  const durationMins =
    typeof body.durationMins === 'number' && Number.isFinite(body.durationMins) && body.durationMins > 0 && body.durationMins <= 1440
      ? Math.round(body.durationMins)
      : 60;
  if (body.jobId) {
    const { data: job, error: jobError } = await supabaseAdmin.from('jobs').select('id').eq('id', body.jobId).eq('user_id', auth.userId).maybeSingle();
    if (jobError) return NextResponse.json({ error: 'Could not verify the linked job.' }, { status: 503 });
    if (!job) return NextResponse.json({ error: 'jobId does not belong to this workspace.' }, { status: 400 });
  }
  if (body.startTime != null && (typeof body.startTime !== 'string' || Number.isNaN(Date.parse(body.startTime)))) {
    return NextResponse.json({ error: 'startTime must be a valid date-time or null.' }, { status: 400 });
  }
  const participants = Array.isArray(body.participants)
    ? [...new Set(body.participants.filter((name): name is string => typeof name === 'string').map((name) => name.trim()).filter(Boolean))].slice(0, 30)
    : [];
  const matchesRequest = (existing: { text: string; kind?: string; status?: string; duration_mins: number; start_time: string | null; job_id: string | null; location_text: string | null; join_url?: string | null; join_link?: string | null; brief_delivery?: string | null; lat: number | null; lng: number | null; notes: string | null }) =>
    existing.text === text &&
    (existing.kind ?? 'meeting') === kind &&
    (existing.status ?? 'scheduled') === status &&
    existing.duration_mins === durationMins &&
    existing.start_time === (body.startTime ?? null) &&
    existing.job_id === (body.jobId ?? null) &&
    existing.location_text === (body.locationText ?? null) &&
    (existing.join_url ?? null) === (body.joinUrl ?? null) &&
    (existing.join_link ?? null) === (body.joinLink ?? null) &&
    (existing.brief_delivery ?? null) === (body.briefDelivery ?? null) &&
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
    const { data: existing, error: lookupError } = await supabaseAdmin.from('meetings').select('id,text,kind,status,duration_mins,start_time,job_id,location_text,brief_delivery,lat,lng,notes').eq('user_id', auth.userId).eq('integration_request_id', body.requestId).maybeSingle();
    if (lookupError) return NextResponse.json({ error: 'Could not check the existing meeting request.' }, { status: 503 });
    if (existing) return recoverExisting(existing);
  }
  if (body.joinUrl != null && typeof body.joinUrl !== 'string') return NextResponse.json({ error: 'joinUrl must be text or null.' }, { status: 400 });
  if (body.joinLink != null && typeof body.joinLink !== 'string') return NextResponse.json({ error: 'joinLink must be text or null.' }, { status: 400 });
  if (body.briefDelivery != null && typeof body.briefDelivery !== 'string') return NextResponse.json({ error: 'briefDelivery must be text or null.' }, { status: 400 });
  if (body.briefDelivery != null && !['on_demand', 'before', 'morning'].includes(body.briefDelivery)) return NextResponse.json({ error: 'briefDelivery must be on_demand, before or morning.' }, { status: 400 });
  if (body.lat != null && (typeof body.lat !== 'number' || !Number.isFinite(body.lat) || Math.abs(body.lat) > 90)) return NextResponse.json({ error: 'lat must be between -90 and 90.' }, { status: 400 });
  if (body.lng != null && (typeof body.lng !== 'number' || !Number.isFinite(body.lng) || Math.abs(body.lng) > 180)) return NextResponse.json({ error: 'lng must be between -180 and 180.' }, { status: 400 });

  const { data, error } = await supabaseAdmin
    .from('meetings')
    .insert({
      user_id: auth.userId,
      text,
      kind,
      status,
      duration_mins: durationMins,
      start_time: body.startTime ?? null,
      source: machineAuth.ok ? 'claude' : 'manual',
      integration_request_id: machineAuth.ok ? body.requestId ?? null : null,
      job_id: body.jobId ?? null,
      location_text: body.locationText ?? null,
      join_url: typeof body.joinUrl === 'string' ? body.joinUrl.trim() || null : (body.joinUrl === null ? null : null),
      join_link: typeof body.joinLink === 'string' ? body.joinLink.trim() || null : (body.joinLink === null ? null : null),
      brief_delivery: body.briefDelivery === null ? null : (typeof body.briefDelivery === 'string' ? body.briefDelivery : null),
      lat: body.lat ?? null,
      lng: body.lng ?? null,
      notes: body.notes ?? null,
    })
    .select('id')
    .single();

  if (error?.code === '23505' && machineAuth.ok && body.requestId) {
    // Recover the winning insert when two copies of the same MCP request race.
    const { data: existing, error: retryLookupError } = await supabaseAdmin.from('meetings')
      .select('id,text,kind,status,duration_mins,start_time,job_id,location_text,join_url,join_link,brief_delivery,lat,lng,notes')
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
    return NextResponse.json({ id: data.id, warning: 'The meeting was saved, but attendee state needs review.' }, { status: 201 });
  }
  return NextResponse.json({ id: data.id, alreadyExisted: false, ...attendeeResult });
}

