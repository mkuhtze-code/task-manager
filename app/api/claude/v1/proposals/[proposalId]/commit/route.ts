import { NextRequest, NextResponse } from 'next/server';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { stripSubtaskVerb, subtaskRequestIdFor } from '@/lib/capture/proposalCommitId';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { normalizeDependencyCondition } from '@/lib/taskReadiness';
import {
  assertCompleteWorkspaceContext,
  captureGraphFromWorkspaceContext,
  loadWorkspaceContext,
} from '@/lib/context/workspaceContext';
import { commitCaptureProposals } from '@/lib/capture/commit';
import { resolveCaptureProposals } from '@/lib/capture/resolve';
import type { CaptureProposalItem } from '@/lib/capture/proposal';
import type { CaptureCommitOverrides } from '@/lib/capture/commit';
import type { CaptureGraphContext } from '@/lib/capture/resolve';
import { parseInboundEmail, type ParsedInboundEmail } from '@/lib/integrations/inboundEmailContent';
import { parseRawInboundEmail } from '@/lib/integrations/emailTriage';
import { POST as createMeetingRoute } from '@/app/api/meetings/route';
import { createSubtask } from '@/lib/operations/operationalService';

/** Convert a workspace-local wall clock to UTC without guessing the server zone. */
function localWallToUtc(day: string, clock: string, timeZone: string): string | null {
  const match = clock.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?$/i);
  if (!match || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? '0');
  if (match[3]) {
    if (hour < 1 || hour > 12) return null;
    const pm = /^p/i.test(match[3]);
    hour = hour % 12 + (pm ? 12 : 0);
  }
  if (hour > 23 || minute > 59) return null;
  const target = Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)), hour, minute, 0);
  let guess = target;
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    });
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const parts = Object.fromEntries(formatter.formatToParts(new Date(guess)).filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
      const represented = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
      const correction = target - represented;
      guess += correction;
      if (correction === 0) break;
    }
    return new Date(guess).toISOString();
  } catch { return null; }
}

export const runtime = 'nodejs';

type Context = { params: Promise<{ proposalId: string }> };

async function loadGraph(userId: string): Promise<CaptureGraphContext | null> {
  try {
    let workspace;
    try {
      workspace = await loadWorkspaceContext({
        userId,
        scope: 'lookahead',
        includeSavedPlaces: true,
        includeFuture: true,
        horizonDays: 14,
        maxTasks: 1000,
        maxJobs: 1000,
        maxMeetings: 1000,
        maxTrips: 200,
        maxTripDays: 500,
        maxActivities: 1000,
        orderTasks: false,
      });
    } catch {
      workspace = await loadWorkspaceContext({
        userId,
        scope: 'base',
        timeZone: 'Pacific/Auckland',
        includeSavedPlaces: true,
        orderTasks: false,
      });
    }
    assertCompleteWorkspaceContext(workspace, ['tasks', 'jobs']);
    return captureGraphFromWorkspaceContext(workspace);
  } catch (error) {
    console.error('[proposal-commit] context read failed', error instanceof Error ? error.message : error);
    return null;
  }
}

export async function POST(request: NextRequest, context: Context) {
  let machineAuth = await authenticateClaudeRequest(request, 'tasks:manage');
  if (!machineAuth.ok) {
    const inboxAuth = await authenticateClaudeRequest(request, 'inbox:manage');
    if (inboxAuth.ok) machineAuth = inboxAuth;
  }
  let userId: string;
  let ownerSessionAuth = false;
  const machineScopes: string[] = machineAuth.ok ? machineAuth.scopes : [];
  if (machineAuth.ok) {
    userId = machineAuth.userId;
  } else {
    // The workspace owner can commit an already-approved batch from Dokkit.
    // Machine callers still require their scoped integration credential.
    const sessionAuth = await verifyUser(request);
    if (!sessionAuth.ok) return NextResponse.json({ error: sessionAuth.error }, { status: sessionAuth.status });
    ownerSessionAuth = true;
    userId = sessionAuth.userId;
  }

  let body: { confirmed?: unknown } = {};
  try { body = await request.json(); } catch {
    return NextResponse.json({ error: 'Invalid JSON body.' }, { status: 400 });
  }
  if (body.confirmed !== true) {
    return NextResponse.json({
      status: 'needs_review',
      error: 'Commit requires confirmed: true after the user has explicitly approved the displayed proposal.',
      committed: false,
    }, { status: 428 });
  }

  const { proposalId } = await context.params;
  if (!/^[0-9a-f-]{36}$/i.test(proposalId)) return NextResponse.json({ error: 'Invalid proposal id.' }, { status: 400 });

  const { data: batch, error: batchError } = await supabaseAdmin
    .from('integration_proposals')
    .select('id,user_id,raw_text,proposals,status,expires_at,source')
    .eq('id', proposalId)
    .eq('user_id', userId)
    .maybeSingle();

  if (batchError) {
    console.error('[proposal-commit] proposal lookup failed', batchError.message);
    return NextResponse.json({ error: 'Could not load the pending proposal.' }, { status: 500 });
  }
  if (!batch) return NextResponse.json({ error: 'Proposal not found for this workspace.' }, { status: 404 });
  if (batch.status === 'committed') return NextResponse.json({ status: 'committed', committed: true, message: 'This proposal was already committed.' });
  // A Claude-originated proposal may be committed directly after the user
  // explicitly confirms the exact proposed changes in the conversation.
  // Email and every other external source retain the owner-only Incoming gate.
  const conversationallyConfirmed = machineAuth.ok &&
    machineAuth.scopes.includes('tasks:manage') &&
    (batch.source === 'claude' || batch.source === 'agent') &&
    batch.status === 'needs_review' &&
    body.confirmed === true;
  const ownerApprovedIncoming = ownerSessionAuth && batch.status === 'approved';
  const machineApprovedIncoming = machineAuth.ok && machineAuth.scopes.includes('inbox:manage') && batch.status === 'approved';
  if (!conversationallyConfirmed && !ownerApprovedIncoming && !machineApprovedIncoming) {
    return NextResponse.json({ status: 'needs_review', error: 'This source requires explicit owner approval in Dokkit Incoming. Direct task creation is limited to Claude-originated batches authorised with tasks:manage.', committed: false }, { status: 409 });
  }
  if (new Date(batch.expires_at).getTime() <= Date.now()) {
    await supabaseAdmin.from('integration_proposals').update({ status: 'expired' }).eq('id', proposalId).eq('user_id', userId);
    return NextResponse.json({ error: 'This proposal expired. Stage a fresh proposal before committing.' }, { status: 410 });
  }

  // Keep the readable email with every task created from this batch. The
  // linked inbound message is the source; raw_text is the fallback if the
  // provider row was removed after staging.
  let sourceEmail: ParsedInboundEmail | null = null;
  if (batch.source === 'email') {
    const { data: linked, error: emailError } = await supabaseAdmin.from('inbound_messages')
      .select('subject,from_address,received_at,body_text')
      .eq('proposal_batch_id', batch.id).eq('user_id', userId)
      .order('created_at', { ascending: true }).limit(1).maybeSingle();
    if (emailError) console.error('[proposal-commit] email context lookup failed', emailError.message);
    sourceEmail = linked
      ? parseInboundEmail({
          subject: linked.subject ?? '',
          from: linked.from_address ?? '',
          receivedAt: linked.received_at ?? null,
          text: linked.body_text ?? '',
        })
      : parseRawInboundEmail(batch.raw_text ?? '');
  }

  const graph = await loadGraph(userId);
  if (!graph) return NextResponse.json({ error: 'Could not refresh authorised task context.' }, { status: 503 });
  if (!Array.isArray(batch.proposals)) {
    return NextResponse.json({ error: 'Stored proposal data is invalid.' }, { status: 500 });
  }
  const storedProposals = batch.proposals as CaptureProposalItem[];
  const alreadyCreated = storedProposals.filter((proposal) => proposal.status === 'created');
  const pending = storedProposals.filter((proposal) => proposal.status !== 'created' && proposal.status !== 'excluded');
  const openTaskIds = new Set(graph.tasks
    .filter((task) => !['done', 'completed', 'closed'].includes(task.status))
    .map((task) => task.id));
  const groundedPending = pending.map((proposal) => {
    const clean = { ...proposal };
    if (clean.jobId && !graph.jobs.some((job) => job.id === clean.jobId)) clean.jobId = null;
    if (clean.locationText && !clean.travelRequirement && !clean.meetingKind && clean.legacyFields?.taskRevision !== true && clean.legacyFields?.explicitAddress !== true && !graph.places.some((place) =>
      [place.name, ...(place.keywords ?? [])].some((candidate) =>
        candidate.trim().toLocaleLowerCase() === clean.locationText?.trim().toLocaleLowerCase()
      )
    )) clean.locationText = null;
    if (clean.operation === 'update' && (!clean.existingTaskId || !openTaskIds.has(clean.existingTaskId))) {
      clean.blocked = true;
      clean.blockReason = 'The task this proposal targeted is no longer open in this workspace. Stage a fresh proposal.';
    }
    return clean;
  });
  const resolvedPending = batch.source === 'agent'
    // Structured agent proposals have already been validated and grounded at
    // staging. Do not invoke Capture's natural-language/entity resolver again.
    // Workspace ownership and open target checks above are repeated immediately
    // before commit, so bypassing interpretation does not bypass validation.
    ? groundedPending
    : (() => {
        const resolved = resolveCaptureProposals({
          rawText: batch.raw_text,
          proposals: groundedPending,
          context: graph,
        });
        const groundedById = new Map(groundedPending.map((proposal) => [proposal.proposalId, proposal]));
        return resolved.map((proposal) => {
          const original = groundedById.get(proposal.proposalId);
          // Explicit task revisions have already validated their exact field allow-list,
          // workspace Job and target task. Do not re-infer or overwrite those values.
          return original?.legacyFields?.taskRevision === true ? original : proposal;
        });
      })();
  const stagedProposals = [...alreadyCreated, ...resolvedPending];

  const { data: orderRow } = await supabaseAdmin.from('tasks')
    .select('order_index').eq('user_id', userId)
    .order('order_index', { ascending: false }).limit(1).maybeSingle();
  let nextOrder = Number(orderRow?.order_index ?? 0) + 1;

  const timeZone = typeof (storedProposals as Array<{ legacyFields?: { timeZone?: unknown } }>).find((item) => typeof item.legacyFields?.timeZone === 'string')?.legacyFields?.timeZone === 'string'
    ? String((storedProposals as Array<{ legacyFields?: { timeZone?: unknown } }>).find((item) => typeof item.legacyFields?.timeZone === 'string')?.legacyFields?.timeZone)
    : 'UTC';
  const canCreateMeetingFromCapture = machineAuth.ok && machineScopes.includes('meetings:manage');
  const result = await commitCaptureProposals({
    rawText: batch.raw_text,
    proposals: stagedProposals,
    context: { supportsUpdates: true, defaultEstimateMins: 0 },
    ...(canCreateMeetingFromCapture ? {
      createMeeting: async (meeting) => {
        const startTime = meeting.date && meeting.time ? localWallToUtc(meeting.date, meeting.time, timeZone) : null;
        const meetingRequest = new NextRequest('https://dokkit.space/app/api/meetings', {
          method: 'POST', headers: { authorization: request.headers.get('authorization') ?? '', 'content-type': 'application/json' },
          body: JSON.stringify({
            requestId: meeting.idempotencyTaskId ?? meeting.proposalId,
            text: meeting.text,
            kind: meeting.kind,
            durationMins: meeting.estimateMins ?? 30,
            startTime,
            plannedDate: meeting.date,
            jobId: meeting.jobId,
            locationText: meeting.locationText,
            notes: meeting.about ? 'About: ' + meeting.about : null,
            ...(meeting.person ? { participants: [meeting.person] } : {}),
          }),
        });
        const response = await createMeetingRoute(meetingRequest);
        const data = await response.json().catch(() => ({}));
        return response.ok && typeof data.id === 'string' ? data.id : null;
      },
    } : {}),
    createWait: async (wait) => {
      const { data, error } = await supabaseAdmin
        .from('waiting_items')
        .insert({
          user_id: userId,
          title: wait.title,
          kind: wait.kind,
          waiting_on: wait.waitingOn,
          since_date: wait.sinceDate,
          follow_up_on: wait.followUpOn,
          follow_up_default: wait.followUpDefault,
          note: wait.note,
          source_type: wait.sourceType,
          source_id: wait.sourceId,
        })
        .select('id')
        .single();
      if (error || !data?.id) throw new Error(error?.message || 'Could not save this wait.');
      return data.id as string;
    },
    appendSubtask: async (parentTaskId, text) => {
      const cleanedText = stripSubtaskVerb(text);
      const requestId = subtaskRequestIdFor(parentTaskId, cleanedText);
      const result = await createSubtask(userId, { taskId: parentTaskId, requestId, text: cleanedText });
      return !!result?.subtask?.id;
    },
    write: async (overrides: CaptureCommitOverrides) => {
      if (overrides.updateTaskId) {
        let existingRow: Record<string, any> | null = null;
        if (overrides.preserveExistingFields) {
          const { data: existingTask, error: existingTaskError } = await supabaseAdmin.from('tasks')
            .select('id,text,info,priority,estimate_mins,surface_date,due_date,intended_time,time_role,trigger_condition,location_text,requires_visit,job_id')
            .eq('id', overrides.updateTaskId).eq('user_id', userId).maybeSingle();
          if (existingTaskError) throw new Error(existingTaskError.message);
          existingRow = existingTask ?? null;
        }
        const keep = <T,>(proposed: T | null | undefined, existing: T | null | undefined): T | null =>
          proposed === null || proposed === undefined ? (existing ?? null) : proposed;
        const patch = {
          updated_at: new Date().toISOString(),
          text: overrides.text.trim() || existingRow?.text || overrides.text,
          estimate_mins: overrides.preserveExistingFields && Number(overrides.estimateMins) === 0 && Number(existingRow?.estimate_mins) > 0
            ? existingRow!.estimate_mins
            : (overrides.estimateMins ?? existingRow?.estimate_mins ?? 0),
          surface_date: overrides.preserveExistingFields ? keep(overrides.surfaceDate, existingRow?.surface_date) : overrides.surfaceDate,
          due_date: overrides.preserveExistingFields ? keep(overrides.dueDate, existingRow?.due_date) : overrides.dueDate,
          intended_time: overrides.preserveExistingFields ? keep(overrides.intendedTime, existingRow?.intended_time) : overrides.intendedTime,
          time_role: overrides.preserveExistingFields ? keep(overrides.timeRole, existingRow?.time_role) : overrides.timeRole,
          trigger_condition: overrides.preserveExistingFields ? keep(overrides.triggerCondition, existingRow?.trigger_condition) : overrides.triggerCondition,
          location_text: overrides.preserveExistingFields ? keep(overrides.locationText, existingRow?.location_text) : overrides.locationText,
          requires_visit: overrides.preserveExistingFields ? keep(overrides.requiresVisit ?? null, existingRow?.requires_visit) : (overrides.requiresVisit ?? null),
          job_id: overrides.preserveExistingFields ? keep(overrides.jobId, existingRow?.job_id) : overrides.jobId,
          ...(overrides.info !== undefined ? { info: overrides.info } : {}),
          ...(overrides.priority !== undefined ? { priority: overrides.priority ?? 0 } : {}),
        };
        let updateQuery = supabaseAdmin.from('tasks')
          .update(patch).eq('id', overrides.updateTaskId).eq('user_id', userId)
          .neq('status', 'done').neq('status', 'completed').neq('status', 'closed');
        if (overrides.expectedUpdatedAt) updateQuery = updateQuery.eq('updated_at', overrides.expectedUpdatedAt);
        const { data, error } = await updateQuery.select('id').maybeSingle();
        if (error) throw new Error(error.message);
        if (data) return data.id;

        // If the task update committed but the proposal batch outcome did not,
        // a retry arrives with the old expectedUpdatedAt. Verify the requested
        // end state before reporting a concurrency conflict.
        const { data: current, error: currentError } = await supabaseAdmin.from('tasks')
          .select('id,text,info,priority,estimate_mins,surface_date,due_date,intended_time,time_role,trigger_condition,location_text,job_id')
          .eq('id', overrides.updateTaskId).eq('user_id', userId).maybeSingle();
        if (currentError) throw new Error(currentError.message);
        const alreadyApplied = !!current &&
          current.text === patch.text &&
          (overrides.info === undefined || current.info === overrides.info) &&
          (overrides.priority === undefined || (current.priority ?? 0) === (overrides.priority ?? 0)) &&
          current.estimate_mins === patch.estimate_mins &&
          current.surface_date === patch.surface_date &&
          current.due_date === patch.due_date &&
          current.intended_time === patch.intended_time &&
          current.time_role === patch.time_role &&
          current.trigger_condition === patch.trigger_condition &&
          current.location_text === patch.location_text &&
          current.job_id === patch.job_id;
        if (alreadyApplied) return current.id;
        throw new Error('The target task changed after it was read. Refresh it before revising.');
      }

      const { data: existing, error: lookupError } = await supabaseAdmin.from('tasks')
        .select('id').eq('id', overrides.idempotencyTaskId).eq('user_id', userId).maybeSingle();
      if (lookupError) throw new Error(lookupError.message);
      if (existing) return existing.id;

      const dependencyFields = normalizeDependencyCondition({
        depends_on_task_id: overrides.dependsOnTaskId ?? null,
        time_role: overrides.timeRole,
        trigger_condition: overrides.triggerCondition,
      });
      const { data, error } = await supabaseAdmin.from('tasks').insert({
        id: overrides.idempotencyTaskId,
        user_id: userId,
        text: overrides.text,
        status: 'pending',
        source: 'came_up',
        estimate_mins: overrides.estimateMins,
        logged_mins: 0,
        started_at: null,
        due_today: false,
        order_index: nextOrder++,
        surface_date: overrides.surfaceDate,
        due_date: overrides.dueDate,
        intended_time: overrides.intendedTime,
        location_text: overrides.locationText,
        lat: null,
        lng: null,
        requires_visit: overrides.requiresVisit ?? null,
        drive_mins_to_next: 0,
        route_polyline: null,
        info: overrides.info ?? sourceEmail?.summary ?? '',
        source_email_subject: sourceEmail?.subject || null,
        source_email_from: sourceEmail?.from || null,
        source_email_received_at: sourceEmail?.receivedAt || null,
        source_email_summary: sourceEmail?.summary || null,
        source_email_body: sourceEmail?.readableBody || null,
        job_id: overrides.jobId,
        priority: overrides.priority ?? 0,
        original_input: overrides.originalInput,
        time_role: dependencyFields.time_role,
        trigger_condition: dependencyFields.trigger_condition ?? null,
        depends_on_task_id: dependencyFields.depends_on_task_id ?? null,
        created_via: batch.source === 'email' || batch.source === 'native' || batch.source === 'shared_record' || batch.source === 'meeting_voice'
          ? batch.source
          : batch.source === 'agent' ? 'agent' : 'claude',
      }).select('id').single();
      if (error) {
        if (error.code === '23505') {
          const { data: retry } = await supabaseAdmin.from('tasks')
            .select('id').eq('id', overrides.idempotencyTaskId).eq('user_id', userId).maybeSingle();
          if (retry) return retry.id;
        }
        throw new Error(error.message);
      }
      return data.id;
    },
  });

  const { error: persistError } = await supabaseAdmin.from('integration_proposals')
    .update({
      proposals: result.proposals,
      status: result.completed ? 'committed' : batch.status === 'approved' ? 'approved' : 'needs_review',
      committed_at: result.completed ? new Date().toISOString() : null,
    })
    .eq('id', proposalId).eq('user_id', userId).eq('status', batch.status);
  if (persistError) console.error('[proposal-commit] outcome could not be persisted', persistError.message);

  return NextResponse.json({
    status: result.completed ? 'committed' : 'partially_committed',
    committed: result.results.filter((item) => item.status === 'created').length,
    results: result.results,
    remainingReview: result.proposals.filter((proposal) => proposal.status !== 'created' && proposal.selected !== false),
    message: result.completed ? 'Approved proposals were written to the Dokkit task ledger.' : 'Some proposals remain in review; no further writes were attempted for them.',
  }, { status: result.completed ? 200 : 207 });
}
