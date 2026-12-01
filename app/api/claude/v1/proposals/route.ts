import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { interpretCapture } from '@/lib/capture/interpret';
import { resolveCaptureProposals, type CaptureGraphContext } from '@/lib/capture/resolve';
import { createAgentCaptureInterpretation } from '@/lib/capture/agentProposalBatch';
import type { CaptureProposalItem } from '@/lib/capture/proposal';

export const runtime = 'nodejs';

async function loadGraph(userId: string): Promise<{ graph: CaptureGraphContext; error: string | null }> {
  const [tasks, jobs, savedPlaces] = await Promise.all([
    supabaseAdmin.from('tasks')
      .select('id,text,status,job_id,surface_date,due_date')
      .eq('user_id', userId).neq('status', 'done'),
    supabaseAdmin.from('jobs').select('id,name,location_text').eq('user_id', userId),
    supabaseAdmin.from('saved_places').select('id,name,keywords').eq('user_id', userId),
  ]);
  if (tasks.error || jobs.error || savedPlaces.error) return { graph: { tasks: [], jobs: [], places: [] }, error: 'Could not load the authorised task and job context.' };
  return {
    graph: {
      tasks: (tasks.data ?? []).map((task) => ({
        id: task.id, text: task.text, status: task.status,
        jobId: task.job_id, surfaceDate: task.surface_date, dueDate: task.due_date,
      })),
      jobs: (jobs.data ?? []).map((job) => ({ id: job.id, name: job.name, aliases: job.location_text ? [job.location_text] : [] })),
      places: [
        ...(savedPlaces.data ?? []).map((place) => ({ id: place.id, name: place.name, keywords: place.keywords ?? [] })),
        ...(jobs.data ?? []).filter((job) => !!job.location_text).map((job) => ({ id: job.id, name: job.location_text as string })),
      ],
    },
    error: null,
  };
}

export async function POST(request: NextRequest) {
  const auth = await authenticateClaudeRequest(request, 'tasks:manage');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  let body: {
    rawText?: unknown;
    batch?: unknown;
    source?: unknown;
    timeZone?: unknown;
  } = {};
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const { graph, error: graphError } = await loadGraph(auth.userId);
  if (graphError) return NextResponse.json({ error: graphError }, { status: 503 });

  let rawText = '';
  let proposals: CaptureProposalItem[] = [];
  let source: 'claude' | 'agent' = body.source === 'agent' ? 'agent' : 'claude';

  if (typeof body.rawText === 'string' && body.rawText.trim()) {
    rawText = body.rawText.trim().slice(0, 20_000);
    const timeZone = typeof body.timeZone === 'string' ? body.timeZone : 'UTC';
    let todayIso: string;
    try { todayIso = new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date()); }
    catch { return NextResponse.json({ error: 'timeZone must be a valid IANA time-zone name.' }, { status: 400 }); }
    const interpretation = interpretCapture({
      text: rawText,
      source: 'text',
      todayIso,
      userId: auth.userId,
      lexicon: graph.jobs.flatMap((job) => [job.name, ...(job.aliases ?? [])]),
    });
    if (!interpretation.proposals.length) {
      return NextResponse.json({
        status: 'needs_input',
        needsReview: true,
        message: interpretation.message || 'Capture could not identify a task proposal. Nothing was saved.',
        proposals: [],
      }, { status: 422 });
    }
    proposals = resolveCaptureProposals({
      rawText,
      proposals: interpretation.proposals,
      context: graph,
    });
  } else if (body.batch && typeof body.batch === 'object') {
    const staged = createAgentCaptureInterpretation(body.batch, graph);
    if (!staged) return NextResponse.json({ error: 'The supplied agent proposal batch is invalid or targets unavailable work.' }, { status: 400 });
    rawText = staged.rawText;
    proposals = staged.proposals;
    source = 'agent';
  } else {
    return NextResponse.json({ error: 'Provide rawText or a validated agent proposal batch.' }, { status: 400 });
  }

  // Capture proposals are staged as a short-lived execution record. The MCP
  // caller may commit this Claude-originated batch in the same authorised action;
  // external sources continue to use the separate Incoming approval path.
  const safeProposals = proposals.map((proposal) => ({
    ...proposal,
    jobName: proposal.jobId ? graph.jobs.find((job) => job.id === proposal.jobId)?.name ?? null : null,
    selected: true,
    status: 'pending' as const,
    idempotencyTaskId: proposal.idempotencyTaskId ?? randomUUID(),
    createdTaskId: null,
  }));
  const batchId = randomUUID();
  const { data, error: saveError } = await supabaseAdmin
    .from('integration_proposals')
    .insert({
      id: batchId,
      user_id: auth.userId,
      token_id: auth.tokenId,
      source,
      raw_text: rawText,
      proposals: safeProposals,
      status: 'needs_review',
    })
    .select('id,created_at,expires_at')
    .single();

  if (saveError || !data) {
    console.error('[claude-proposals] stage failed', saveError?.message);
    return NextResponse.json({ error: 'Could not stage the proposal for review.' }, { status: 500 });
  }

  return NextResponse.json({
    status: 'needs_review',
    proposalId: data.id,
    reviewUrl: '/app/integrations/claude/review/' + data.id,
    createdAt: data.created_at,
    expiresAt: data.expires_at,
    reviewRequired: true,
    committed: false,
    message: 'Nothing has been written. Present these proposals to the user and call the commit endpoint only after explicit approval.',
    proposals: safeProposals.map((proposal) => ({
      proposalId: proposal.proposalId,
      operation: proposal.operation,
      title: proposal.summary,
      sourceText: proposal.sourceText ?? null,
      surfaceDate: proposal.surfaceDate ?? null,
      dueDate: proposal.dueDate ?? null,
      intendedTime: proposal.intendedTime ?? null,
      timeRole: proposal.timeRole ?? null,
      jobId: proposal.jobId ?? null,
      jobName: proposal.jobName ?? null,
      locationText: proposal.locationText ?? null,
      estimateMins: proposal.estimateMins ?? null,
      confidence: proposal.confidence ?? null,
      needsReview: true,
      blocked: proposal.blocked ?? false,
      blockReason: proposal.blockReason ?? null,
    })),
  }, { status: 201 });
}
