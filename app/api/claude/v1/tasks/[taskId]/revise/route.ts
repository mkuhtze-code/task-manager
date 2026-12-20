import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { POST as commitProposals } from '@/app/api/claude/v1/proposals/[proposalId]/commit/route';
import type { CaptureProposalItem } from '@/lib/capture/proposal';

export const runtime = 'nodejs';

type Context = { params: Promise<{ taskId: string }> };

function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function validClock(value: unknown): value is string {
  return typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/**
 * Stage a confirmed, allow-listed edit as an update-shaped Capture proposal.
 * The existing commit endpoint remains the only task writer; expectedUpdatedAt
 * is carried through the proposal to the final database update as a CAS guard.
 */
export async function POST(request: NextRequest, context: Context) {
  const auth = await authenticateClaudeRequest(request, 'tasks:manage');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const { taskId } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(taskId)) return NextResponse.json({ error: 'Invalid task id.' }, { status: 400 });

  let body: { confirmed?: unknown; requestId?: unknown; expectedUpdatedAt?: unknown; changes?: unknown } = {};
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  if (body.confirmed !== true) {
    return NextResponse.json({ error: 'Task revision requires confirmed:true after explicit user confirmation.' }, { status: 428 });
  }
  if (typeof body.requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId)) {
    return NextResponse.json({ error: 'A stable UUID requestId is required for retry-safe task revision.' }, { status: 400 });
  }
  if (typeof body.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(body.expectedUpdatedAt))) {
    return NextResponse.json({ error: 'A valid expectedUpdatedAt value is required.' }, { status: 400 });
  }
  if (!body.changes || typeof body.changes !== 'object' || Array.isArray(body.changes)) {
    return NextResponse.json({ error: 'A changes object is required.' }, { status: 400 });
  }

  const changes = body.changes as Record<string, unknown>;
  const allowed = ['text','estimateMins','surfaceDate','dueDate','intendedTime','timeRole','locationText','jobId','triggerCondition','priority'];
  if (!Object.keys(changes).length || Object.keys(changes).some((key) => !allowed.includes(key))) {
    return NextResponse.json({ error: 'Changes must contain only supported task fields.' }, { status: 400 });
  }
  if ('text' in changes && (typeof changes.text !== 'string' || !changes.text.trim() || changes.text.length > 500)) {
    return NextResponse.json({ error: 'text must contain 1–500 characters.' }, { status: 400 });
  }
  if ('estimateMins' in changes && (typeof changes.estimateMins !== 'number' || !Number.isInteger(changes.estimateMins) || changes.estimateMins < 0 || changes.estimateMins > 1440)) {
    return NextResponse.json({ error: 'estimateMins must be an integer from 0 to 1440.' }, { status: 400 });
  }
  for (const field of ['surfaceDate','dueDate'] as const) {
    if (field in changes && changes[field] !== null && !validDate(changes[field])) {
      return NextResponse.json({ error: field + ' must be a valid YYYY-MM-DD date or null.' }, { status: 400 });
    }
  }
  if ('intendedTime' in changes && changes.intendedTime !== null && !validClock(changes.intendedTime)) {
    return NextResponse.json({ error: 'intendedTime must be HH:mm or null.' }, { status: 400 });
  }
  if ('timeRole' in changes && !['act','event','deadline','arrival','conditional','unknown'].includes(String(changes.timeRole))) {
    return NextResponse.json({ error: 'timeRole is not supported.' }, { status: 400 });
  }
  for (const field of ['locationText','triggerCondition'] as const) {
    const value = changes[field];
    if (field in changes && value !== null && (typeof value !== 'string' || value.length > 500)) {
      return NextResponse.json({ error: field + ' must be at most 500 characters or null.' }, { status: 400 });
    }
  }
  if ('jobId' in changes && changes.jobId !== null && (typeof changes.jobId !== 'string' || !/^[0-9a-f-]{36}$/i.test(changes.jobId))) {
    return NextResponse.json({ error: 'jobId must be a valid id or null.' }, { status: 400 });
  }
  if ('priority' in changes && changes.priority !== null && (!Number.isInteger(changes.priority) || Number(changes.priority) < 0 || Number(changes.priority) > 3)) {
    return NextResponse.json({ error: 'priority must be an integer from 0 to 3.' }, { status: 400 });
  }

  const canonicalChanges = Object.fromEntries(Object.keys(changes).sort().map((key) => [key, changes[key]]));
  const rawText = JSON.stringify({ taskId, expectedUpdatedAt: body.expectedUpdatedAt, changes: canonicalChanges });
  const { data: existingBatch, error: existingError } = await supabaseAdmin.from('integration_proposals')
    .select('id,raw_text,status,expires_at')
    .eq('user_id', auth.userId).eq('source', 'claude').eq('request_id', body.requestId).maybeSingle();
  if (existingError) return NextResponse.json({ error: 'Could not check the existing task revision request.' }, { status: 503 });
  if (existingBatch) {
    if (existingBatch.raw_text !== rawText) return NextResponse.json({ error: 'This requestId was already used for different task revision details.' }, { status: 409 });
    if (existingBatch.status === 'committed') {
      return NextResponse.json({ updated: true, alreadyExisted: true, status: 'committed', batchId: existingBatch.id, taskId, requestId: body.requestId });
    }
    if (existingBatch.expires_at && new Date(existingBatch.expires_at).getTime() <= Date.now()) {
      return NextResponse.json({ error: 'This task revision request expired. Use a new requestId.' }, { status: 410 });
    }
    if (existingBatch.status !== 'needs_review') {
      return NextResponse.json({ error: 'This requestId is already attached to a non-revisable proposal batch.' }, { status: 409 });
    }
  }

  const { data: task, error: taskError } = await supabaseAdmin.from('tasks')
    .select('id,text,status,updated_at,estimate_mins,surface_date,due_date,intended_time,time_role,location_text,job_id,trigger_condition,priority')
    .eq('id', taskId).eq('user_id', auth.userId).maybeSingle();
  if (taskError) return NextResponse.json({ error: 'Could not load the task for revision.' }, { status: 503 });
  if (!task) return NextResponse.json({ error: 'Task not found in this workspace.' }, { status: 404 });

  // If the commit write succeeded but proposal-state persistence failed, a
  // retry must report the requested end state instead of a misleading stale
  // version conflict. The matching requestId/raw payload proves this is the
  // same revision attempt; matching values make the retry safely idempotent.
  const currentValues: Record<string, unknown> = {
    text: task.text,
    estimateMins: task.estimate_mins,
    surfaceDate: task.surface_date,
    dueDate: task.due_date,
    intendedTime: task.intended_time,
    timeRole: task.time_role,
    locationText: task.location_text,
    jobId: task.job_id,
    triggerCondition: task.trigger_condition,
    priority: task.priority ?? 0,
  };
  const requestedValuesMatch = Object.entries(changes).every(([field, value]) =>
    currentValues[field] === (field === 'text' && typeof value === 'string' ? value.trim() : value)
  );
  if (existingBatch && existingBatch.status === 'needs_review' && requestedValuesMatch) {
    return NextResponse.json({ updated: true, alreadyApplied: true, status: 'committed', batchId: existingBatch.id, taskId, requestId: body.requestId });
  }

  if (task.status === 'done' || task.status === 'completed' || task.status === 'closed') {
    return NextResponse.json({ error: 'Completed tasks cannot be revised through this tool.' }, { status: 409 });
  }
  if (!task.updated_at || new Date(task.updated_at).getTime() !== new Date(body.expectedUpdatedAt).getTime()) {
    return NextResponse.json({ error: 'The task changed since it was read. Refresh it before revising.', conflict: true }, { status: 409 });
  }

  const jobId = 'jobId' in changes ? changes.jobId : task.job_id;
  if (typeof jobId === 'string') {
    const { data: job, error: jobError } = await supabaseAdmin.from('jobs')
      .select('id').eq('id', jobId).eq('user_id', auth.userId).maybeSingle();
    if (jobError) return NextResponse.json({ error: 'Could not verify the linked Job.' }, { status: 503 });
    if (!job) return NextResponse.json({ error: 'jobId does not belong to this workspace.' }, { status: 400 });
  }

  const value = (field: string, current: unknown) => field in changes ? changes[field] : current;
  const effectiveSurface = value('surfaceDate', task.surface_date) as string | null;
  let effectiveDue = value('dueDate', task.due_date) as string | null;
  if (effectiveSurface && effectiveDue && effectiveDue.slice(0, 10) < effectiveSurface.slice(0, 10)) {
    if ('dueDate' in changes) {
      return NextResponse.json({ error: 'dueDate cannot be before surfaceDate.' }, { status: 400 });
    }
    // Moving the surface date later must not leave a due date in the past.
    // Keep the due date honest by moving it to the new surface date.
    effectiveDue = effectiveSurface;
  }
  const proposal: CaptureProposalItem = {
    proposalId: randomUUID(),
    operation: 'update',
    summary: typeof changes.text === 'string' ? changes.text.trim() : task.text,
    sourceText: rawText,
    surfaceDate: effectiveSurface,
    dueDate: effectiveDue,
    intendedTime: value('intendedTime', task.intended_time) as string | null,
    timeRole: (value('timeRole', task.time_role) || 'unknown') as CaptureProposalItem['timeRole'],
    estimateMins: Number(value('estimateMins', task.estimate_mins) ?? 0),
    existingTaskId: taskId,
    jobId: jobId as string | null,
    locationText: value('locationText', task.location_text) as string | null,
    triggerCondition: value('triggerCondition', task.trigger_condition) as string | null,
    ...('priority' in changes ? { priority: changes.priority === null ? 0 : changes.priority as number } : {}),
    blocked: false,
    selected: true,
    status: 'pending',
    idempotencyTaskId: randomUUID(),
    legacyFields: { kind: 'action', actionVerb: 'revise', expectedUpdatedAt: task.updated_at, taskRevision: true },
  };

  let batchId = existingBatch?.id as string | undefined;
  if (!existingBatch) {
    batchId = randomUUID();
    const { data: saved, error: saveError } = await supabaseAdmin.from('integration_proposals')
      .insert({
        id: batchId,
        user_id: auth.userId,
        token_id: auth.tokenId,
        source: 'claude',
        request_id: body.requestId,
        raw_text: rawText,
        proposals: [proposal],
        status: 'needs_review',
      })
      .select('id')
      .single();
    if (saveError || !saved) {
      // Concurrent retries can both observe no batch before one wins the
      // unique (user_id, source, request_id) insert. Re-read and reuse that
      // winner rather than turning an idempotent retry into a 503.
      if (saveError?.code === '23505') {
        const { data: racedBatch, error: racedError } = await supabaseAdmin.from('integration_proposals')
          .select('id,raw_text,status,expires_at')
          .eq('user_id', auth.userId).eq('source', 'claude').eq('request_id', body.requestId).maybeSingle();
        if (racedError) return NextResponse.json({ error: 'Could not recover the existing task revision request.' }, { status: 503 });
        if (!racedBatch) return NextResponse.json({ error: 'Could not stage the confirmed task revision.' }, { status: 503 });
        if (racedBatch.raw_text !== rawText) return NextResponse.json({ error: 'This requestId was already used for different task revision details.' }, { status: 409 });
        if (racedBatch.status === 'committed') {
          return NextResponse.json({ updated: true, alreadyExisted: true, status: 'committed', batchId: racedBatch.id, taskId, requestId: body.requestId });
        }
        if (racedBatch.status !== 'needs_review') {
          return NextResponse.json({ error: 'This requestId is already attached to a non-revisable proposal batch.' }, { status: 409 });
        }
        if (racedBatch.expires_at && new Date(racedBatch.expires_at).getTime() <= Date.now()) {
          return NextResponse.json({ error: 'This task revision request expired. Use a new requestId.' }, { status: 410 });
        }
        batchId = racedBatch.id;
      } else {
        return NextResponse.json({ error: 'Could not stage the confirmed task revision.' }, { status: 503 });
      }
    } else {
      batchId = saved.id;
    }
  }

  const commitBatchId = batchId;
  if (!commitBatchId) return NextResponse.json({ error: 'Could not stage the confirmed task revision.' }, { status: 503 });

  const authorization = request.headers.get('authorization') || '';
  const headers = new Headers({ authorization, 'content-type': 'application/json' });
  const response = await commitProposals(new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(commitBatchId) + '/commit', request.url), {
    method: 'POST',
    headers,
    body: JSON.stringify({ confirmed: true }),
  }), { params: Promise.resolve({ proposalId: commitBatchId }) });
  const result = await response.json();
  const updated = response.status === 200 && result.status === 'committed' && Number(result.committed) > 0;
  return NextResponse.json({ ...result, updated, taskId, revision: true, requestId: body.requestId, batchId: commitBatchId }, { status: response.status });
}
