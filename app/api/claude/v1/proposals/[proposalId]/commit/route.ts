import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { verifyClaudeApiKey, auditClaudeApi } from '@/lib/claude/apiAuth';
import { commitCaptureProposals } from '@/lib/capture/commit';
import type { CaptureProposalItem } from '@/lib/capture/proposal';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: { proposalId: string } },
) {
  const auth = await verifyClaudeApiKey(req, 'write:commit');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }
  if (body.approved !== true) {
    return NextResponse.json({
      status: 'needs_review',
      error: 'Explicit user approval is required before commit.',
      required: { approved: true },
    }, { status: 409 });
  }

  const proposalId = context.params.proposalId;
  if (!/^[0-9a-f-]{36}$/i.test(proposalId)) return NextResponse.json({ error: 'Invalid proposal ID' }, { status: 400 });
  const now = new Date().toISOString();
  const { data: saved, error: readError } = await supabaseAdmin
    .from('claude_proposals')
    .select('id, user_id, raw_text, context_date, proposals, status, expires_at')
    .eq('id', proposalId)
    .eq('user_id', auth.userId)
    .maybeSingle();
  if (readError) return NextResponse.json({ error: 'Could not load proposal' }, { status: 503 });
  if (!saved) return NextResponse.json({ error: 'Proposal not found' }, { status: 404 });
  if (saved.status === 'committed') return NextResponse.json({ status: 'committed', proposalId, proposals: saved.proposals });
  if (saved.status !== 'pending' || saved.expires_at <= now) {
    if (saved.status === 'pending') {
      await supabaseAdmin.from('claude_proposals').update({ status: 'expired' }).eq('id', proposalId).eq('user_id', auth.userId);
    }
    return NextResponse.json({ error: 'Proposal has expired or is no longer pending' }, { status: 410 });
  }

  const proposals = Array.isArray(saved.proposals) ? saved.proposals as CaptureProposalItem[] : [];
  if (proposals.length === 0) return NextResponse.json({ error: 'Proposal contains no actions' }, { status: 422 });
  const selected = proposals.filter((proposal) => proposal.selected !== false && proposal.status !== 'excluded' && proposal.status !== 'created');
  if (selected.length === 0) return NextResponse.json({ error: 'No reviewable actions were selected' }, { status: 422 });

  const jobIds = [...new Set(selected.map((proposal) => proposal.jobId).filter((id): id is string => !!id))];
  if (jobIds.length) {
    const { data: jobs, error } = await supabaseAdmin.from('jobs').select('id').eq('user_id', auth.userId).in('id', jobIds);
    if (error) return NextResponse.json({ error: 'Could not validate job links' }, { status: 503 });
    const valid = new Set((jobs ?? []).map((job) => job.id));
    const invalid = jobIds.filter((id) => !valid.has(id));
    if (invalid.length) return NextResponse.json({
      status: 'needs_review',
      error: 'One or more proposed job links are no longer valid. Review the proposal again.',
      invalidJobIds: invalid,
    }, { status: 409 });
  }

  const updateIds = [...new Set(selected.map((proposal) => proposal.operation === 'update' ? proposal.existingTaskId : null).filter((id): id is string => !!id))];
  if (updateIds.length) {
    const { data: existing, error } = await supabaseAdmin.from('tasks').select('id').eq('user_id', auth.userId).neq('status', 'done').in('id', updateIds);
    if (error) return NextResponse.json({ error: 'Could not validate task updates' }, { status: 503 });
    const valid = new Set((existing ?? []).map((task) => task.id));
    const invalid = updateIds.filter((id) => !valid.has(id));
    if (invalid.length) return NextResponse.json({
      status: 'needs_review',
      error: 'One or more proposed task updates no longer match an open task. Nothing was committed.',
      invalidTaskIds: invalid,
    }, { status: 409 });
  }

  const { data: lastTask, error: orderError } = await supabaseAdmin
    .from('tasks').select('order_index').eq('user_id', auth.userId)
    .order('order_index', { ascending: false }).limit(1).maybeSingle();
  if (orderError) return NextResponse.json({ error: 'Could not prepare task ordering' }, { status: 503 });
  let nextOrder = Number(lastTask?.order_index ?? 0) + 1;

  const committed = await commitCaptureProposals({
    rawText: saved.raw_text,
    proposals,
    context: { surfaceDate: saved.context_date, supportsUpdates: true, origin: 'claude' },
    write: async (overrides) => {
      const commonPatch: Record<string, unknown> = {
        text: overrides.text,
        surface_date: overrides.surfaceDate,
        due_date: overrides.dueDate,
        intended_time: overrides.intendedTime,
        location_text: overrides.locationText,
        job_id: overrides.jobId,
        time_role: overrides.timeRole,
        trigger_condition: overrides.triggerCondition,
      };
      if (overrides.estimateMins > 0) commonPatch.estimate_mins = overrides.estimateMins;
      if (overrides.updateTaskId) {
        const { data, error } = await supabaseAdmin.from('tasks')
          .update(commonPatch)
          .eq('id', overrides.updateTaskId)
          .eq('user_id', auth.userId)
          .select('id')
          .maybeSingle();
        if (error) throw new Error(error.message);
        return data?.id ?? null;
      }

      const payload = {
        id: overrides.idempotencyTaskId,
        user_id: auth.userId,
        ...commonPatch,
        status: 'pending',
        source: 'came_up',
        estimate_mins: overrides.estimateMins,
        logged_mins: 0,
        started_at: null,
        due_today: false,
        order_index: nextOrder++,
        original_input: saved.raw_text,
        info: '',
        origin: 'claude',
      };
      const { data, error } = await supabaseAdmin.from('tasks').insert(payload).select('id').single();
      if (!error && data) return data.id;
      if (error?.code === '23505') {
        const { data: existing, error: lookupError } = await supabaseAdmin.from('tasks')
          .select('id').eq('id', overrides.idempotencyTaskId).eq('user_id', auth.userId).maybeSingle();
        if (!lookupError && existing) return existing.id;
      }
      throw new Error(error?.message || 'Task write was not confirmed');
    },
  });

  const allSettled = committed.proposals.every((proposal) =>
    proposal.status === 'created' || proposal.status === 'excluded' || proposal.selected === false
  );
  const nextStatus = allSettled ? 'committed' : 'pending';
  const { error: saveError } = await supabaseAdmin.from('claude_proposals')
    .update({ proposals: committed.proposals, status: nextStatus, updated_at: new Date().toISOString() })
    .eq('id', proposalId).eq('user_id', auth.userId);
  if (saveError) console.error('[claude-api] proposal result save failed', saveError.message);

  const createdTaskIds = committed.proposals
    .filter((proposal) => proposal.status === 'created' && proposal.createdTaskId)
    .map((proposal) => proposal.createdTaskId);
  await auditClaudeApi(auth.userId, auth.keyId, 'proposal.commit', {
    proposalId,
    createdCount: createdTaskIds.length,
    pendingCount: committed.proposals.filter((proposal) => proposal.status === 'failed').length,
  });

  return NextResponse.json({
    status: nextStatus === 'committed' ? 'committed' : 'partial',
    proposalId,
    createdTaskIds,
    proposals: committed.proposals,
  });
}
