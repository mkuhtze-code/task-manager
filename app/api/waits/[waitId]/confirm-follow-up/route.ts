import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { workspaceTimeZone } from '@/lib/operations/mcpExpansion';
import { localDateInZone } from '@/lib/intelligence/waitingOnServer';
import { buildWaitingOn, calendarDaysBetween, type FollowUpKind, type WaitKind } from '@/lib/intelligence/waitingOn';

export const runtime = 'nodejs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest, { params }: { params: Promise<{ waitId: string }> }) {
  const auth = await verifyUser(req);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const { waitId } = await params;
  if (!UUID.test(waitId)) return NextResponse.json({ error: 'Wait not found.' }, { status: 404 });

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  if (body.confirmed !== true) {
    return NextResponse.json({ error: 'Confirm before adding a follow-up task.' }, { status: 400 });
  }

  const { data: row, error } = await supabaseAdmin
    .from('waiting_items')
    .select('id,title,kind,waiting_on,since_date,follow_up_on,follow_up_default,note,source_type,source_id,follow_up_task_id,resolved_at,created_at')
    .eq('id', waitId)
    .eq('user_id', auth.userId)
    .maybeSingle();
  if (error) return NextResponse.json({ error: 'Could not read this wait.' }, { status: 503 });
  if (!row) return NextResponse.json({ error: 'Wait not found.' }, { status: 404 });
  if (row.resolved_at) return NextResponse.json({ error: 'This wait is already closed.' }, { status: 409 });

  if (row.follow_up_task_id) {
    const { data: task } = await supabaseAdmin
      .from('tasks').select('id,text,status').eq('id', row.follow_up_task_id).eq('user_id', auth.userId).maybeSingle();
    if (task) return NextResponse.json({ task, alreadyCreated: true });
  }

  const zone = await workspaceTimeZone(auth.userId);
  const today = localDateInZone(new Date(), zone.timeZone);
  const record = {
    id: String(row.id),
    title: String(row.title),
    kind: (row.kind as WaitKind) ?? 'other',
    waitingOn: String(row.waiting_on),
    sinceDate: row.since_date ? String(row.since_date).slice(0, 10) : null,
    followUpOn: row.follow_up_on ? String(row.follow_up_on).slice(0, 10) : null,
    followUpDefault: (row.follow_up_default as FollowUpKind | null) ?? null,
    note: row.note ?? null,
    sourceType: row.source_type ?? null,
    sourceId: row.source_id ?? null,
    followUpTaskId: null,
    resolvedAt: null,
    createdAt: String(row.created_at),
  };
  const { data: overrideRows } = await supabaseAdmin
    .from('wait_timing_overrides')
    .select('kind,normal_days')
    .eq('user_id', auth.userId);
  const overrides: Partial<Record<WaitKind, number>> = {};
  for (const overrideRow of (overrideRows ?? []) as Array<{ kind: string; normal_days: number }>) {
    if (overrideRow.kind === row.kind && Number.isFinite(overrideRow.normal_days)) {
      overrides[overrideRow.kind as WaitKind] = overrideRow.normal_days;
    }
  }
  const { data: closedRows } = await supabaseAdmin
    .from('waiting_items')
    .select('kind,since_date,created_at,closed_at,resolved_at')
    .eq('user_id', auth.userId)
    .not('closed_at', 'is', null);
  const history = ((closedRows ?? []) as Array<Record<string, any>>).flatMap((closed) => {
    if (closed.kind !== row.kind) return [];
    const closedAt = closed.closed_at ?? closed.resolved_at;
    if (!closedAt) return [];
    const openedDate = closed.since_date
      ? String(closed.since_date).slice(0, 10)
      : localDateInZone(String(closed.created_at), zone.timeZone);
    const days = calendarDaysBetween(openedDate, localDateInZone(String(closedAt), zone.timeZone));
    return days != null && days >= 0 ? [{ kind: row.kind as WaitKind, days }] : [];
  });
  const item = buildWaitingOn({ today, records: [record], timing: { history, overrides } }).items[0];
  if (!item || (item.followUpStatus !== 'due' && item.followUpStatus !== 'late') || !item.followUp) {
    return NextResponse.json({ error: 'No follow-up is due. Set a follow-up date first.' }, { status: 409 });
  }
  if (item.followUp.kind !== 'task') {
    return NextResponse.json({ error: 'This follow-up is a draft to send yourself. Copy it from the Waiting screen.' }, { status: 400 });
  }

  const { data: created, error: insertError } = await supabaseAdmin
    .from('tasks')
    .insert({
      user_id: auth.userId,
      text: item.followUp.taskText,
      status: 'pending',
      source: 'came_up',
      estimate_mins: 0,
      logged_mins: 0,
      started_at: null,
      due_today: false,
      order_index: 0,
      surface_date: null,
      due_date: null,
      intended_time: null,
      location_text: null,
      lat: null,
      lng: null,
      requires_visit: null,
      drive_mins_to_next: 0,
      route_polyline: null,
      info: '',
      job_id: null,
      original_input: null,
      time_role: 'act',
      trigger_condition: null,
      created_via: 'manual',
    })
    .select('id,text,status')
    .single();
  if (insertError || !created) {
    console.error('[api/waits] follow-up task failed', insertError?.message);
    return NextResponse.json({ error: 'Could not add the follow-up task.' }, { status: 503 });
  }

  const { error: linkError } = await supabaseAdmin
    .from('waiting_items')
    .update({ follow_up_task_id: created.id, updated_at: new Date().toISOString() })
    .eq('id', waitId)
    .eq('user_id', auth.userId);
  if (linkError) {
    return NextResponse.json({ task: created, alreadyCreated: false, warning: 'Task added, but its link to this wait could not be saved.' }, { status: 201 });
  }
  return NextResponse.json({ task: created, alreadyCreated: false }, { status: 201 });
}
