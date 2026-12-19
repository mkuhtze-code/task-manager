import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { workspaceTimeZone } from '@/lib/operations/mcpExpansion';
import { loadWaitingOn, localDateInZone } from '@/lib/intelligence/waitingOnServer';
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

export async function GET(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const zone = await workspaceTimeZone(auth.userId);
  const today = localDateInZone(new Date(), zone.timeZone);
  try {
    const waitingOn = await loadWaitingOn(auth.userId, { today, timeZone: zone.timeZone });
    return NextResponse.json({ today, timeZone: zone.timeZone, waitingOn });
  } catch (error) {
    console.error('[api/waits] read failed', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'Could not read waits.' }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  let body: Record<string, unknown> = {};
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const title = text(body.title, 200);
  const waitingOn = text(body.waitingOn, 200);
  if (!title) return NextResponse.json({ error: 'Say what is waiting.' }, { status: 400 });
  if (!waitingOn) return NextResponse.json({ error: 'Say who it waits on.' }, { status: 400 });
  const kind = typeof body.kind === 'string' && WAIT_KINDS.includes(body.kind as any) ? body.kind : null;
  if (!kind) return NextResponse.json({ error: 'Choose a wait type.' }, { status: 400 });
  const followUpDefault = body.followUpDefault == null || body.followUpDefault === ''
    ? null
    : typeof body.followUpDefault === 'string' && FOLLOW_UP_KINDS.includes(body.followUpDefault as any)
      ? body.followUpDefault
      : undefined;
  if (followUpDefault === undefined) return NextResponse.json({ error: 'Follow-up type must be task, email or message.' }, { status: 400 });
  const sourceType = body.sourceType == null || body.sourceType === ''
    ? null
    : typeof body.sourceType === 'string' && WAIT_SOURCE_TYPES.includes(body.sourceType as any)
      ? body.sourceType
      : undefined;
  if (sourceType === undefined) return NextResponse.json({ error: 'Unsupported related record type.' }, { status: 400 });
  const sourceId = body.sourceId == null || body.sourceId === ''
    ? null
    : typeof body.sourceId === 'string' && UUID.test(body.sourceId)
      ? body.sourceId
      : undefined;
  if (sourceId === undefined) return NextResponse.json({ error: 'sourceId must be a UUID.' }, { status: 400 });
  const note = body.note == null || body.note === '' ? null : text(body.note, 1000);
  if (body.note != null && body.note !== '' && !note) return NextResponse.json({ error: 'Note must be text.' }, { status: 400 });
  if (typeof body.note === 'string' && body.note.length > 1000) return NextResponse.json({ error: 'Note is too long.' }, { status: 400 });

  const zone = await workspaceTimeZone(auth.userId);
  const today = localDateInZone(new Date(), zone.timeZone);
  const warnings: string[] = [];
  const since = parseWaitDate(body.since, today);
  if (since.input && !since.date) warnings.push('No date was recognised for "since"; no date was stored.');
  const followUpOn = parseWaitDate(body.followUpOn, today);
  if (followUpOn.input && !followUpOn.date) warnings.push('No date was recognised for the follow-up; no follow-up date was stored.');

  const { data, error } = await supabaseAdmin
    .from('waiting_items')
    .insert({
      user_id: auth.userId,
      title,
      kind,
      waiting_on: waitingOn,
      since_date: since.date,
      follow_up_on: followUpOn.date,
      follow_up_default: followUpDefault,
      note,
      source_type: sourceType,
      source_id: sourceId,
    })
    .select('id,title,kind,waiting_on,since_date,follow_up_on,follow_up_default,note,source_type,source_id,follow_up_task_id,resolved_at,created_at,closed_at,closed_reason,outcome,outcome_at')
    .single();
  if (error || !data) {
    console.error('[api/waits] create failed', error?.message);
    return NextResponse.json({ error: 'Could not save this wait.' }, { status: 503 });
  }
  return NextResponse.json({ record: data, warnings }, { status: 201 });
}
