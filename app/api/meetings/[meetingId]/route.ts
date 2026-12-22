import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { assertCanUseMeetings } from '@/lib/billing/serverEntitlements';
import type { CommitmentKind, CommitmentStatus, Meeting } from '@/lib/meetingTypes';
import { normalizeCommitmentDetails } from '@/lib/meetings/commitmentDetails';

export const runtime = 'nodejs';

type RevisionBody = {
  expectedUpdatedAt?: string;
  text?: string;
  kind?: CommitmentKind;
  status?: CommitmentStatus;
  durationMins?: number;
  startTime?: string | null;
  plannedDate?: string | null;
  jobId?: string | null;
  tripId?: string | null;
  locationText?: string | null;
  lat?: number | null;
  lng?: number | null;
  notes?: string | null;
  details?: unknown;
};

const kinds: CommitmentKind[] = ['appointment', 'meeting', 'call', 'inspection', 'event', 'booking', 'other'];
const statuses: CommitmentStatus[] = ['scheduled', 'tentative', 'completed', 'cancelled', 'no_show'];

function sameJsonValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) return false;
  const aObj = a as Record<string, unknown>;
  const bObj = b as Record<string, unknown>;
  const aKeys = Object.keys(aObj);
  const bKeys = Object.keys(bObj);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((key) => Object.prototype.hasOwnProperty.call(bObj, key) && sameJsonValue(aObj[key], bObj[key]));
}

function sameRevision(row: Meeting, patch: Record<string, unknown>) {
  return Object.entries(patch).every(([key, value]) => {
    const current = (row as unknown as Record<string, unknown>)[key];
    if (key === 'details') return sameJsonValue(current, value);
    return current === value;
  });
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ meetingId: string }> }) {
  const machineAuth = await authenticateClaudeRequest(req, 'meetings:manage');
  // Agent writes must use the MCP revise tool, which enforces confirmed:true,
  // request replay safety and the canonical operational-service contract.
  if (machineAuth.ok) {
    return NextResponse.json({ error: 'Use the confirmed MCP commitment revision workflow for machine writes.' }, { status: 403 });
  }
  const auth = await verifyUser(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const gate = await assertCanUseMeetings(auth.userId);
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });
  const { meetingId } = await params;

  let body: RevisionBody;
  try { body = await req.json() as RevisionBody; }
  catch { return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 }); }

  if (typeof body.expectedUpdatedAt !== 'string' ||
      !Number.isFinite(Date.parse(body.expectedUpdatedAt)) ||
      !/(?:Z|[+-][0-9]{2}:[0-9]{2})$/i.test(body.expectedUpdatedAt)) {
    return NextResponse.json({ error: 'expectedUpdatedAt must be copied from the commitment updated_at value.' }, { status: 400 });
  }

  const patch: Record<string, unknown> = {};
  if (body.text !== undefined) {
    if (typeof body.text !== 'string' || !body.text.trim()) return NextResponse.json({ error: 'text cannot be empty.' }, { status: 400 });
    patch.text = body.text.trim();
  }
  if (body.kind !== undefined) {
    if (!kinds.includes(body.kind)) return NextResponse.json({ error: 'Unsupported commitment kind.' }, { status: 400 });
    patch.kind = body.kind;
  }
  if (body.status !== undefined) {
    if (!statuses.includes(body.status)) return NextResponse.json({ error: 'Unsupported commitment status.' }, { status: 400 });
    patch.status = body.status;
  }
  if (body.durationMins !== undefined) {
    if (!Number.isInteger(body.durationMins) || body.durationMins < 1 || body.durationMins > 1440) return NextResponse.json({ error: 'durationMins must be between 1 and 1440.' }, { status: 400 });
    patch.duration_mins = body.durationMins;
  }
  if (body.startTime !== undefined) {
    if (body.startTime !== null && (typeof body.startTime !== 'string' || !Number.isFinite(Date.parse(body.startTime)))) return NextResponse.json({ error: 'startTime must be a valid date-time or null.' }, { status: 400 });
    patch.start_time = body.startTime;
  }
  if (body.plannedDate !== undefined) {
    if (body.plannedDate !== null && (typeof body.plannedDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.plannedDate) || Number.isNaN(Date.parse(`${body.plannedDate}T00:00:00Z`)))) return NextResponse.json({ error: 'plannedDate must be a YYYY-MM-DD date or null.' }, { status: 400 });
    patch.planned_date = body.plannedDate;
  }
  if (body.jobId !== undefined) {
    if (body.jobId !== null && typeof body.jobId !== 'string') return NextResponse.json({ error: 'jobId must be a job id or null.' }, { status: 400 });
    if (body.jobId) {
      const { data: job, error } = await supabaseAdmin.from('jobs').select('id').eq('id', body.jobId).eq('user_id', auth.userId).maybeSingle();
      if (error) return NextResponse.json({ error: 'Could not verify the linked job.' }, { status: 503 });
      if (!job) return NextResponse.json({ error: 'jobId does not belong to this workspace.' }, { status: 400 });
    }
    patch.job_id = body.jobId;
  }
  if (body.tripId !== undefined) {
    if (body.tripId !== null && typeof body.tripId !== 'string') return NextResponse.json({ error: 'tripId must be a trip id or null.' }, { status: 400 });
    if (body.tripId) {
      const { data: trip, error } = await supabaseAdmin.from('trips').select('id').eq('id', body.tripId).eq('user_id', auth.userId).maybeSingle();
      if (error) return NextResponse.json({ error: 'Could not verify the linked trip.' }, { status: 503 });
      if (!trip) return NextResponse.json({ error: 'tripId does not belong to this workspace.' }, { status: 400 });
    }
    patch.trip_id = body.tripId;
  }
  if (body.locationText !== undefined) {
    if (body.locationText !== null && typeof body.locationText !== 'string') return NextResponse.json({ error: 'locationText must be text or null.' }, { status: 400 });
    patch.location_text = typeof body.locationText === 'string' ? body.locationText.trim() || null : null;
  }
  for (const [key, value, limit] of [['lat', body.lat, 90], ['lng', body.lng, 180]] as const) {
    if (value !== undefined) {
      if (value !== null && (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > limit)) return NextResponse.json({ error: key + ' is outside its valid range.' }, { status: 400 });
      patch[key] = value;
    }
  }
  if (body.notes !== undefined) {
    if (body.notes !== null && typeof body.notes !== 'string') return NextResponse.json({ error: 'notes must be text or null.' }, { status: 400 });
    patch.notes = typeof body.notes === 'string' ? body.notes.trim() || null : null;
  }
  if (body.details !== undefined) {
    const checked = normalizeCommitmentDetails(body.details);
    if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 });
    patch.details = checked.value;
  }
  if (Object.keys(patch).length === 0) return NextResponse.json({ error: 'No commitment changes supplied.' }, { status: 400 });

  const { data: current, error: readError } = await supabaseAdmin.from('meetings').select('*')
    .eq('id', meetingId).eq('user_id', auth.userId).maybeSingle();
  if (readError) return NextResponse.json({ error: 'Could not load the commitment.' }, { status: 503 });
  if (!current) return NextResponse.json({ error: 'Commitment not found.' }, { status: 404 });
  if (current.updated_at !== body.expectedUpdatedAt) {
    if (sameRevision(current as Meeting, patch)) return NextResponse.json({ meeting: current, alreadyApplied: true, verified: true });
    return NextResponse.json({ error: 'This commitment changed since it was read. Refresh before revising.', current }, { status: 409 });
  }

  const { data: saved, error: saveError } = await supabaseAdmin.from('meetings')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', meetingId).eq('user_id', auth.userId).eq('updated_at', body.expectedUpdatedAt)
    .select('*').maybeSingle();
  if (saveError) {
    console.error('[api/meetings/:id] revision', saveError);
    return NextResponse.json({ error: 'Could not save the commitment.' }, { status: 500 });
  }
  if (!saved) {
    const { data: latest, error: latestError } = await supabaseAdmin.from('meetings').select('*')
      .eq('id', meetingId).eq('user_id', auth.userId).maybeSingle();
    if (latestError) return NextResponse.json({ error: 'The save result could not be verified.' }, { status: 503 });
    if (latest && sameRevision(latest as Meeting, patch)) return NextResponse.json({ meeting: latest, alreadyApplied: true, verified: true });
    return NextResponse.json({ error: 'This commitment changed while it was being saved. Refresh and try again.', current: latest }, { status: 409 });
  }

  const { data: verified, error: verifyError } = await supabaseAdmin.from('meetings').select('*')
    .eq('id', meetingId).eq('user_id', auth.userId).single();
  if (verifyError || !verified) return NextResponse.json({ error: 'The commitment save could not be verified.' }, { status: 503 });
  return NextResponse.json({ meeting: verified, alreadyApplied: false, verified: true });
}

/** Delete one owned Dokkit meeting. Shared records leave Today and Meetings too. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ meetingId: string }> }) {
  const machineAuth = await authenticateClaudeRequest(req, 'meetings:manage');
  if (machineAuth.ok) {
    return NextResponse.json({ error: 'Use the confirmed MCP commitment workflow for machine writes.' }, { status: 403 });
  }
  const auth = await verifyUser(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const gate = await assertCanUseMeetings(auth.userId);
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });
  const { meetingId } = await params;
  if (!/^[0-9a-zA-Z-]{8,64}$/.test(meetingId)) {
    return NextResponse.json({ error: 'meetingId is invalid.' }, { status: 400 });
  }
  const { data: removed, error } = await supabaseAdmin.from('meetings')
    .delete()
    .eq('id', meetingId)
    .eq('user_id', auth.userId)
    .select('id')
    .maybeSingle();
  if (error) {
    console.error('[api/meetings/:id] delete', error);
    return NextResponse.json({ error: 'Could not delete the meeting.' }, { status: 500 });
  }
  if (!removed) return NextResponse.json({ error: 'Meeting not found.' }, { status: 404 });
  return NextResponse.json({ ok: true, deleted: true, id: meetingId });
}
