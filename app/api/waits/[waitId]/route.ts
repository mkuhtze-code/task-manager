import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { workspaceTimeZone } from '@/lib/operations/mcpExpansion';
import { localDateInZone } from '@/lib/intelligence/waitingOnServer';
import {
  FOLLOW_UP_KINDS,
  WAIT_KINDS,
  WAIT_SOURCE_TYPES,
  parseWaitDate,
} from '@/lib/intelligence/waitingOn';

export const runtime = 'nodejs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ waitId: string }> }) {
  const auth = await verifyUser(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { waitId } = await params;
  if (!UUID.test(waitId)) return NextResponse.json({ error: 'Wait not found.' }, { status: 404 });

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const existing = await supabaseAdmin
    .from('waiting_items')
    .select('id,title,kind,waiting_on,since_date,follow_up_on,follow_up_default,note,source_type,source_id,resolved_at,closed_at,closed_reason,outcome')
    .eq('id', waitId)
    .eq('user_id', auth.userId)
    .maybeSingle();
  if (existing.error) return NextResponse.json({ error: 'Could not read this wait.' }, { status: 503 });
  if (!existing.data) return NextResponse.json({ error: 'Wait not found.' }, { status: 404 });

  const patch: Record<string, unknown> = {};
  const nowIso = new Date().toISOString();
  if (body.resolved !== undefined) {
    if (typeof body.resolved !== 'boolean') return NextResponse.json({ error: 'resolved must be true or false.' }, { status: 400 });
    patch.resolved_at = body.resolved ? nowIso : null;
    if (body.resolved) {
      patch.closed_at = nowIso;
      patch.closed_reason = 'owner_closed';
      patch.closed_evidence = { reason: 'owner_closed', closed_at: nowIso };
    } else {
      const existingReason = existing.data.closed_reason;
      if (existingReason && existingReason !== 'owner_closed') {
        return NextResponse.json({ error: 'This wait closed from real evidence. It cannot be reopened.' }, { status: 409 });
      }
      patch.closed_at = null;
      patch.closed_reason = null;
      patch.closed_evidence = null;
    }
  }
  if (body.outcome !== undefined) {
    if (body.outcome !== 'accepted' && body.outcome !== 'declined') {
      return NextResponse.json({ error: 'outcome must be accepted or declined.' }, { status: 400 });
    }
    if (existing.data.kind !== 'quote') {
      return NextResponse.json({ error: 'Only a quote wait has an accepted or declined outcome.' }, { status: 400 });
    }
    if (body.confirmed !== true) {
      return NextResponse.json({ error: 'Confirm the quote outcome before it closes the wait.' }, { status: 400 });
    }
    patch.outcome = body.outcome;
    patch.outcome_at = nowIso;
    patch.closed_at = nowIso;
    patch.closed_reason = body.outcome === 'accepted' ? 'quote_accepted' : 'quote_declined';
    patch.closed_evidence = { reason: patch.closed_reason, closed_at: nowIso, outcome: body.outcome };
  }
  if (body.title !== undefined) {
    const title = text(body.title, 200);
    if (!title) return NextResponse.json({ error: 'Say what is waiting.' }, { status: 400 });
    patch.title = title;
  }
  if (body.waitingOn !== undefined) {
    const waitingOn = text(body.waitingOn, 200);
    if (!waitingOn) return NextResponse.json({ error: 'Say who it waits on.' }, { status: 400 });
    patch.waiting_on = waitingOn;
  }
  if (body.kind !== undefined) {
    if (typeof body.kind !== 'string' || !WAIT_KINDS.includes(body.kind as any)) return NextResponse.json({ error: 'Choose a wait type.' }, { status: 400 });
    patch.kind = body.kind;
  }
  if (body.followUpDefault !== undefined) {
    if (body.followUpDefault !== null && body.followUpDefault !== ''
      && (typeof body.followUpDefault !== 'string' || !FOLLOW_UP_KINDS.includes(body.followUpDefault as any))) {
      return NextResponse.json({ error: 'Follow-up type must be task, email or message.' }, { status: 400 });
    }
    patch.follow_up_default = body.followUpDefault || null;
  }
  if (body.note !== undefined) {
    if (body.note !== null && typeof body.note !== 'string') return NextResponse.json({ error: 'Note must be text.' }, { status: 400 });
    if (typeof body.note === 'string' && body.note.length > 1000) return NextResponse.json({ error: 'Note is too long.' }, { status: 400 });
    patch.note = typeof body.note === 'string' ? body.note.trim() || null : null;
  }
  if (body.sourceType !== undefined) {
    if (body.sourceType !== null && body.sourceType !== ''
      && (typeof body.sourceType !== 'string' || !WAIT_SOURCE_TYPES.includes(body.sourceType as any))) {
      return NextResponse.json({ error: 'Unsupported related record type.' }, { status: 400 });
    }
    patch.source_type = body.sourceType || null;
  }
  if (body.sourceId !== undefined) {
    if (body.sourceId !== null && body.sourceId !== ''
      && (typeof body.sourceId !== 'string' || !UUID.test(body.sourceId))) {
      return NextResponse.json({ error: 'sourceId must be a UUID.' }, { status: 400 });
    }
    patch.source_id = body.sourceId || null;
  }
  if (body.since !== undefined || body.followUpOn !== undefined) {
    const zone = await workspaceTimeZone(auth.userId);
    const today = localDateInZone(new Date(), zone.timeZone);
    if (body.since !== undefined) {
      const parsed = parseWaitDate(body.since, today);
      if (parsed.input && !parsed.date) return NextResponse.json({ error: 'No date was recognised for "since"; no date was stored.' }, { status: 400 });
      patch.since_date = parsed.date;
    }
    if (body.followUpOn !== undefined) {
      const parsed = parseWaitDate(body.followUpOn, today);
      if (parsed.input && !parsed.date) return NextResponse.json({ error: 'No date was recognised for the follow-up; no date was stored.' }, { status: 400 });
      patch.follow_up_on = parsed.date;
    }
  }
  if (Object.keys(patch).length === 0) return NextResponse.json({ error: 'Nothing to change.' }, { status: 400 });
  patch.updated_at = nowIso;

  const { data, error } = await supabaseAdmin
    .from('waiting_items')
    .update(patch)
    .eq('id', waitId)
    .eq('user_id', auth.userId)
    .select('id,title,kind,waiting_on,since_date,follow_up_on,follow_up_default,note,source_type,source_id,follow_up_task_id,resolved_at,created_at,closed_at,closed_reason,outcome,outcome_at')
    .maybeSingle();
  if (error) return NextResponse.json({ error: 'Could not update this wait.' }, { status: 503 });
  if (!data) return NextResponse.json({ error: 'Wait not found.' }, { status: 404 });
  return NextResponse.json({ record: data });
}
