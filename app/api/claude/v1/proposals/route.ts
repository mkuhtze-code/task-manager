import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { verifyClaudeApiKey, auditClaudeApi } from '@/lib/claude/apiAuth';
import { interpretCapture } from '@/lib/capture/interpret';
import { resolveCaptureProposals } from '@/lib/capture/resolve';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function localDateInTimezone(value: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(value);
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return read('year') + '-' + read('month') + '-' + read('day');
}

export async function POST(req: NextRequest) {
  const auth = await verifyClaudeApiKey(req, 'write:proposals');
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 });
  }
  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) return NextResponse.json({ error: 'text is required' }, { status: 400 });
  if (text.length > 12000) return NextResponse.json({ error: 'text exceeds the 12,000 character limit' }, { status: 413 });

  const { data: settings, error: settingsError } = await supabaseAdmin
    .from('user_settings').select('timezone').eq('user_id', auth.userId).maybeSingle();
  if (settingsError) return NextResponse.json({ error: 'Could not load workspace settings' }, { status: 503 });
  let timezone = settings?.timezone || 'UTC';
  try { new Intl.DateTimeFormat('en-NZ', { timeZone: timezone }); } catch { timezone = 'UTC'; }
  const requestedDate = typeof body.date === 'string' ? body.date : localDateInTimezone(new Date(), timezone);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(requestedDate) || Number.isNaN(new Date(requestedDate + 'T12:00:00Z').getTime()) || new Date(requestedDate + 'T12:00:00Z').toISOString().slice(0, 10) !== requestedDate) {
    return NextResponse.json({ error: 'date must be a valid YYYY-MM-DD calendar date' }, { status: 400 });
  }

  const [tasksResult, jobsResult] = await Promise.all([
    supabaseAdmin.from('tasks').select('id, text, status, job_id, surface_date, due_date')
      .eq('user_id', auth.userId).neq('status', 'done').limit(500),
    supabaseAdmin.from('jobs').select('id, name').eq('user_id', auth.userId).limit(250),
  ]);
  if (tasksResult.error || jobsResult.error) {
    return NextResponse.json({ error: 'Could not load workspace context for Capture' }, { status: 503 });
  }

  const interpretation = interpretCapture({
    text,
    source: 'text',
    todayIso: requestedDate,
    userId: auth.userId,
  });
  const proposals = resolveCaptureProposals({
    rawText: text,
    proposals: interpretation.proposals,
    context: {
      tasks: (tasksResult.data ?? []).map((task) => ({
        id: task.id, text: task.text, status: task.status,
        jobId: task.job_id, surfaceDate: task.surface_date, dueDate: task.due_date,
      })),
      jobs: (jobsResult.data ?? []).map((job) => ({ id: job.id, name: job.name })),
      places: [],
    },
  }).map((proposal) => ({
    ...proposal,
    idempotencyTaskId: proposal.idempotencyTaskId ?? randomUUID(),
    selected: proposal.blocked ? false : true,
    status: proposal.blocked ? 'excluded' : 'pending',
  }));

  if (proposals.length === 0) {
    await auditClaudeApi(auth.userId, auth.keyId, 'proposal.empty', { date: requestedDate });
    return NextResponse.json({
      status: 'no_proposal',
      needsReview: true,
      message: interpretation.message || 'Capture did not find a confirmed task proposal. Nothing was written.',
      proposals: [],
    });
  }

  const { data: saved, error } = await supabaseAdmin
    .from('claude_proposals')
    .insert({
      user_id: auth.userId,
      api_key_id: auth.keyId,
      raw_text: text,
      context_date: requestedDate,
      proposals,
    })
    .select('id, context_date, created_at, expires_at')
    .single();
  if (error || !saved) {
    console.error('[claude-api] proposal save failed', error?.message);
    return NextResponse.json({ error: 'Could not save the proposal for review' }, { status: 503 });
  }

  await auditClaudeApi(auth.userId, auth.keyId, 'proposal.created', {
    proposalId: saved.id,
    date: requestedDate,
    proposalCount: proposals.length,
    blockedCount: proposals.filter((proposal) => proposal.blocked).length,
  });
  return NextResponse.json({
    status: 'needs_review',
    needsReview: true,
    approvalRequired: true,
    proposalId: saved.id,
    date: requestedDate,
    expiresAt: saved.expires_at,
    interpretationMessage: interpretation.message,
    proposals,
    commit: {
      method: 'POST',
      path: '/api/claude/v1/proposals/' + saved.id + '/commit',
      body: { approved: true },
      rule: 'Only call after presenting the exact proposals to the user and receiving explicit approval.',
    },
  }, { status: 201 });
}
