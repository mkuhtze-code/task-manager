import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { resolveCaptureProposals } from '@/lib/capture/resolve';
import { interpretServerCapture, loadServerCaptureContext } from '@/lib/capture/serverCapture';
import { createAgentCaptureInterpretation } from '@/lib/capture/agentProposalBatch';
import type { CaptureProposalItem } from '@/lib/capture/proposal';
import { ensureCaptureKept } from '@/lib/capture/draftFallback';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  const auth = await authenticateClaudeRequest(request, 'tasks:manage');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  let body: {
    rawText?: unknown;
    batch?: unknown;
    source?: unknown;
    timeZone?: unknown;
    requestId?: unknown;
  } = {};
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }

  const { context, error: graphError } = await loadServerCaptureContext(auth.userId);
  if (graphError) return NextResponse.json({ error: graphError }, { status: 503 });
  const graph = context.graph;

  let rawText = '';
  let proposals: CaptureProposalItem[] = [];
  let source: 'claude' | 'agent' = body.source === 'agent' ? 'agent' : 'claude';
  let ignored: Array<{ sourceText: string; reason: string }> = [];

  if (typeof body.rawText === 'string' && body.rawText.trim()) {
    rawText = body.rawText.trim().slice(0, 20_000);
    // Use the request timezone when supplied; otherwise use the stored workspace
    // timezone exactly like the MCP read tools, falling back to UTC only when no
    // valid workspace timezone exists.
    let timeZone = typeof body.timeZone === 'string' ? body.timeZone : null;
    if (!timeZone) {
      const { data: settings } = await supabaseAdmin.from('user_settings')
        .select('timezone').eq('user_id', auth.userId).maybeSingle();
      const stored = typeof settings?.timezone === 'string' ? settings.timezone : null;
      if (stored) {
        try { new Intl.DateTimeFormat('en-CA', { timeZone: stored }); timeZone = stored; }
        catch { timeZone = 'UTC'; }
      } else {
        timeZone = 'UTC';
      }
    }
    let todayIso: string;
    try { todayIso = new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date()); }
    catch { return NextResponse.json({ error: 'timeZone must be a valid IANA time-zone name.' }, { status: 400 }); }
    const interpretation = interpretServerCapture({
      text: rawText,
      todayIso,
      userId: auth.userId,
      context,
    });
    ignored = interpretation.ignored ?? [];
    // Capture never blocks and keeps everything. A dump with no clear task
    // becomes a draft card for review; every uncovered sentence stays in the
    // explicit ignored list with its reason.
    const keptProposals = ensureCaptureKept({ rawText, proposals: interpretation.proposals });
    proposals = resolveCaptureProposals({
      rawText,
      proposals: keptProposals,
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
  const requestId = typeof body.requestId === 'string' ? body.requestId : null;
  if ((source === 'claude' || source === 'agent') && (!requestId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId))) {
    return NextResponse.json({ error: 'A stable UUID requestId is required for retry-safe task creation.' }, { status: 400 });
  }
  if ((source === 'claude' || source === 'agent') && requestId) {
    const { data: existing, error: existingError } = await supabaseAdmin.from('integration_proposals')
      .select('id,raw_text,proposals,status,created_at,expires_at')
      .eq('user_id', auth.userId).eq('source', source).eq('request_id', requestId).maybeSingle();
    if (existingError) return NextResponse.json({ error: 'Could not check the existing task request.' }, { status: 503 });
    if (existing) {
      if (existing.raw_text !== rawText) return NextResponse.json({ error: 'This requestId was already used for different task details.' }, { status: 409 });
      if (source === 'agent' && Array.isArray(existing.proposals) && Array.isArray(body.batch && (body.batch as Record<string, unknown>).proposals)) {
        const prior = existing.proposals as CaptureProposalItem[];
        const incoming = (body.batch as { proposals: CaptureProposalItem[] }).proposals;
        const same = prior.length === incoming.length && incoming.every((item) => {
          const saved = prior.find((candidate) => candidate.proposalId === item.proposalId);
          return !!saved && saved.operation === item.operation && saved.summary === item.summary &&
            (saved.sourceText ?? null) === (item.sourceText ?? null) &&
            (saved.existingTaskId ?? null) === (item.existingTaskId ?? null) &&
            (saved.jobId ?? null) === (item.jobId ?? null) &&
            (saved.locationText ?? null) === (item.locationText ?? null) &&
            (saved.estimateMins ?? null) === (item.estimateMins ?? null) &&
            (saved.surfaceDate ?? null) === (item.surfaceDate ?? null) &&
            (saved.dueDate ?? null) === (item.dueDate ?? null) &&
            (saved.intendedTime ?? null) === (item.intendedTime ?? null) &&
            (saved.timeRole ?? null) === (item.timeRole ?? null) &&
            (saved.blocked ?? false) === (item.blocked ?? false) &&
            (saved.blockReason ?? null) === (item.blockReason ?? null) &&
            (saved.triggerCondition ?? null) === (item.triggerCondition ?? null);
        });
        if (!same) return NextResponse.json({ error: 'This requestId was already used for different structured proposals.' }, { status: 409 });
      }
      if (new Date(existing.expires_at).getTime() <= Date.now() && existing.status !== 'committed') return NextResponse.json({ error: 'This task request has expired; use a new requestId.' }, { status: 410 });
      return NextResponse.json({
        status: existing.status,
        proposalId: existing.id,
        reviewUrl: '/app/integrations/claude/review/' + existing.id,
        createdAt: existing.created_at,
        expiresAt: existing.expires_at,
        reviewRequired: existing.status !== 'committed',
        committed: existing.status === 'committed',
        message: existing.status === 'committed' ? 'This exact request was already committed.' : 'Resuming the existing task request; no duplicate batch was created.',
        ignored,
        proposals: Array.isArray(existing.proposals) ? existing.proposals : [],
      }, { status: 200 });
    }
  }

  const safeProposals = proposals.map((proposal) => ({
    ...proposal,
    legacyFields: {
      ...(proposal.legacyFields ?? {}),
      ...(typeof body.timeZone === 'string' ? { timeZone: body.timeZone } : {}),
    },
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
      request_id: (source === 'claude' || source === 'agent') ? requestId : null,
      raw_text: rawText,
      proposals: safeProposals,
      status: 'needs_review',
    })
    .select('id,created_at,expires_at')
    .single();

  if (saveError || !data) {
    if (saveError?.code === '23505' && requestId && (source === 'claude' || source === 'agent')) {
      const { data: raced, error: raceError } = await supabaseAdmin.from('integration_proposals')
        .select('id,raw_text,proposals,status,created_at,expires_at')
        .eq('user_id', auth.userId).eq('source', source).eq('request_id', requestId).maybeSingle();
      if (raceError) return NextResponse.json({ error: 'The task request collided with another write and could not be recovered.' }, { status: 503 });
      if (raced && raced.raw_text === rawText) {
        return NextResponse.json({
          status: raced.status,
          proposalId: raced.id,
          createdAt: raced.created_at,
          expiresAt: raced.expires_at,
          reviewRequired: raced.status !== 'committed',
          committed: raced.status === 'committed',
          message: 'Recovered the existing request after a concurrent retry; no duplicate batch was created.',
          proposals: Array.isArray(raced.proposals) ? raced.proposals : [],
        }, { status: 200 });
      }
    }
    console.error('[claude-proposals] stage failed', saveError?.message);
    return NextResponse.json({ error: 'Could not stage the proposal for review.' }, { status: 500 });
  }

  const warningList: string[] = [];
  for (const proposal of safeProposals) {
    const legacy = (proposal.legacyFields ?? {}) as Record<string, any>;
    if (typeof legacy.listAppendUnavailable === 'string' && legacy.listAppendUnavailable) {
      warningList.push(`No existing list named "${legacy.listAppendUnavailable}" was found. The item was kept as a task.`);
    }
    const contradiction = proposal.contradiction ?? legacy.contradiction;
    if (contradiction && typeof contradiction.message === 'string') warningList.push(contradiction.message);
    const jobOffer = legacy.jobCreationOffer;
    if (jobOffer && typeof jobOffer.locationText === 'string') {
      warningList.push(`No existing Job matches "${jobOffer.locationText}". The address is saved as the task location; create a Job if you want this work linked.`);
    }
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
    warnings: [...new Set(warningList)],
    ignored,
    proposals: safeProposals.map((proposal) => {
      const legacy = (proposal.legacyFields ?? {}) as Record<string, any>;
      return {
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
        possibleMatch: proposal.possibleMatch ?? null,
        triggerCondition: proposal.triggerCondition ?? null,
        contradiction: proposal.contradiction ?? legacy.contradiction ?? null,
        jobCreationOffer: legacy.jobCreationOffer ?? null,
        subtaskParentTaskId: proposal.subtaskParentTaskId ?? null,
        subtaskParentName: proposal.subtaskParentName ?? null,
        meetingKind: proposal.meetingKind ?? null,
        meetingPerson: proposal.meetingPerson ?? null,
        meetingAbout: proposal.meetingAbout ?? null,
      };
    }),
  }, { status: 201 });
}
