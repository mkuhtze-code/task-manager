import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { assertCanUseMeetings } from '@/lib/billing/serverEntitlements';
import { commitCaptureProposals } from '@/lib/capture/commit';
import type { CaptureProposalItem } from '@/lib/capture/proposal';

export const runtime = 'nodejs';

type Context = { params: { actionId: string } };

/**
 * Promote one recorded meeting action into the canonical task ledger.
 * The meeting action UUID is the task UUID, making retries and concurrent
 * promotion attempts converge on the same task identity.
 */
export async function POST(request: NextRequest, { params }: Context) {
  const machineAuth = await authenticateClaudeRequest(request, 'tasks:manage');
  let userId: string;
  let body: Record<string, unknown> = {};
  if (machineAuth.ok) {
    try { body = await request.json(); } catch {
      return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
    }
    if (body.confirmed !== true) {
      return NextResponse.json({ error: 'Machine promotion requires confirmed:true after a direct user instruction.' }, { status: 428 });
    }
    userId = machineAuth.userId;
  } else {
    const auth = await verifyUser(request);
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
    userId = auth.userId;
    try { body = await request.json(); } catch { body = {}; }
  }

  const gate = await assertCanUseMeetings(userId);
  if (!gate.ok) return NextResponse.json({ error: gate.error }, { status: gate.status });

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(params.actionId)) {
    return NextResponse.json({ error: 'Invalid meeting action id.' }, { status: 400 });
  }

  const { data: action, error: actionError } = await supabaseAdmin
    .from('meeting_actions')
    .select('id,user_id,meeting_id,text,task_id')
    .eq('id', params.actionId)
    .eq('user_id', userId)
    .maybeSingle();
  if (actionError) return NextResponse.json({ error: 'Could not load the meeting action.' }, { status: 503 });
  if (!action) return NextResponse.json({ error: 'Meeting action not found.' }, { status: 404 });

  const cleanDate = (value: unknown): string | null => {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
    const parsed = Date.parse(trimmed + 'T00:00:00Z');
    if (Number.isNaN(parsed)) return null;
    return trimmed;
  };
  const pickedDate = cleanDate(body.date);
  const surfaceDate = cleanDate(body.surfaceDate);
  const dueDate = cleanDate(body.dueDate) ?? pickedDate;
  const intendedTime = typeof body.intendedTime === 'string' ? body.intendedTime.trim() || null : null;

  if (action.task_id) {
    const updates: Record<string, unknown> = {};
    if (dueDate !== null) updates.due_date = dueDate;
    if (surfaceDate !== null) updates.surface_date = surfaceDate;
    if (intendedTime !== null) updates.intended_time = intendedTime;
    if (Object.keys(updates).length > 0) {
      const { error: updateError } = await supabaseAdmin.from('tasks')
        .update(updates).eq('id', action.task_id).eq('user_id', userId);
      if (updateError) return NextResponse.json({ error: 'The linked task could not be updated.' }, { status: 503 });
    }
    const { data: existingTask, error } = await supabaseAdmin.from('tasks')
      .select('id,text,job_id,status').eq('id', action.task_id).eq('user_id', userId).maybeSingle();
    if (error) return NextResponse.json({ error: 'The linked task could not be verified.' }, { status: 503 });
    if (!existingTask) return NextResponse.json({ error: 'The linked task is no longer available in this workspace.' }, { status: 409 });
    return NextResponse.json({ task: existingTask, alreadyPromoted: true, verified: true });
  }

  const { data: meeting, error: meetingError } = await supabaseAdmin.from('meetings')
    .select('id,job_id,location_text,lat,lng').eq('id', action.meeting_id).eq('user_id', userId).maybeSingle();
  if (meetingError) return NextResponse.json({ error: 'Could not load the parent commitment.' }, { status: 503 });
  if (!meeting) return NextResponse.json({ error: 'The parent commitment is no longer available.' }, { status: 404 });

  if (meeting.job_id) {
    const { data: job, error } = await supabaseAdmin.from('jobs').select('id')
      .eq('id', meeting.job_id).eq('user_id', userId).maybeSingle();
    if (error) return NextResponse.json({ error: 'Could not verify the linked Job.' }, { status: 503 });
    if (!job) return NextResponse.json({ error: 'The linked Job is no longer available.' }, { status: 409 });
  }

  const text = typeof action.text === 'string' ? action.text.trim() : '';
  if (!text) return NextResponse.json({ error: 'This action needs a description before it can become a task.' }, { status: 400 });

  const proposal: CaptureProposalItem = {
    proposalId: action.id,
    operation: 'create',
    summary: text,
    sourceText: text,
    surfaceDate,
    dueDate,
    intendedTime,
    timeRole: 'act',
    estimateMins: 0,
    jobId: meeting.job_id,
    locationText: meeting.location_text,
    blocked: false,
    selected: true,
    status: 'pending',
    idempotencyTaskId: action.id,
  };

  const committed = await commitCaptureProposals({
    rawText: text,
    proposals: [proposal],
    context: { supportsUpdates: false, defaultEstimateMins: 0 },
    createId: () => action.id,
    write: async (overrides) => {
      const { data: existing, error: lookupError } = await supabaseAdmin.from('tasks')
        .select('id').eq('id', action.id).eq('user_id', userId).maybeSingle();
      if (lookupError) throw new Error('Could not verify an existing task for this action.');
      if (existing) return existing.id;

      const { data: created, error: insertError } = await supabaseAdmin.from('tasks').insert({
        id: action.id,
        user_id: userId,
        text: overrides.text,
        status: 'pending',
        source: 'came_up',
        estimate_mins: overrides.estimateMins,
        logged_mins: 0,
        started_at: null,
        due_today: false,
        order_index: 0,
        surface_date: overrides.surfaceDate ?? null,
        due_date: overrides.dueDate ?? null,
        intended_time: overrides.intendedTime ?? null,
        location_text: overrides.locationText,
        lat: meeting.lat ?? null,
        lng: meeting.lng ?? null,
        requires_visit: null,
        drive_mins_to_next: 0,
        route_polyline: null,
        info: '',
        job_id: overrides.jobId,
        original_input: overrides.originalInput,
        time_role: 'act',
        trigger_condition: null,
        created_via: 'manual',
      }).select('id').single();
      if (insertError) {
        if (insertError.code === '23505') {
          const { data: retry, error: retryError } = await supabaseAdmin.from('tasks')
            .select('id').eq('id', action.id).eq('user_id', userId).maybeSingle();
          if (!retryError && retry) return retry.id;
        }
        throw new Error('The task could not be created: ' + insertError.message);
      }
      return created.id;
    },
  });

  const taskId = committed.results.find((item) => item.status === 'created')?.taskId;
  if (!committed.completed || !taskId) {
    return NextResponse.json({ error: committed.results[0]?.error || 'The task write could not be verified.' }, { status: 503 });
  }

  const { data: linked, error: linkError } = await supabaseAdmin.from('meeting_actions')
    .update({ task_id: taskId })
    .eq('id', action.id).eq('user_id', userId).is('task_id', null)
    .select('task_id').maybeSingle();
  if (linkError) return NextResponse.json({ error: 'The task exists, but its meeting link could not be verified. Retry this action to finish linking it.' }, { status: 503 });

  if (!linked) {
    const { data: latest, error: latestError } = await supabaseAdmin.from('meeting_actions')
      .select('task_id').eq('id', action.id).eq('user_id', userId).maybeSingle();
    if (latestError || latest?.task_id !== taskId) {
      return NextResponse.json({ error: 'The task exists, but another revision changed this action. Refresh before retrying.' }, { status: 409 });
    }
  }

  const freshUpdates: Record<string, unknown> = {};
  if (dueDate !== null) freshUpdates.due_date = dueDate;
  if (surfaceDate !== null) freshUpdates.surface_date = surfaceDate;
  if (intendedTime !== null) freshUpdates.intended_time = intendedTime;
  if (Object.keys(freshUpdates).length > 0) {
    await supabaseAdmin.from('tasks').update(freshUpdates).eq('id', taskId).eq('user_id', userId);
  }
  const { data: task, error: taskError } = await supabaseAdmin.from('tasks')
    .select('id,text,job_id,status').eq('id', taskId).eq('user_id', userId).single();
  if (taskError || !task) {
    return NextResponse.json({ error: 'The task was linked, but its saved record could not be verified.' }, { status: 503 });
  }

  return NextResponse.json({ task, alreadyPromoted: false, verified: true });
}
