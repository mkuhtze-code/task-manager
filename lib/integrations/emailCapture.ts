import { randomUUID } from 'node:crypto';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { resolveCaptureProposals } from '@/lib/capture/resolve';
import { interpretServerCapture, loadServerCaptureContext } from '@/lib/capture/serverCapture';
import { normalizePoliteEmailRequests } from '@/lib/capture/parseDroppedEmail';
import { classifyEmailAct, parseRawInboundEmail, type InboundEmailContentInput } from './emailTriage';
import { isMeaningfulEmailSubject, parseInboundEmail } from './inboundEmailContent';

function validTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim()) return false;
  try { new Intl.DateTimeFormat('en-NZ', { timeZone: value }).format(new Date()); return true; }
  catch { return false; }
}

function localDateInZone(timeZone: string, now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)?.value;
  const year = part('year'), month = part('month'), day = part('day');
  if (!year || !month || !day) throw new Error('Could not determine workspace-local date.');
  return `${year}-${month}-${day}`;
}

export async function stageInboundEmail(
  userId: string,
  rawText: string,
  timeZone?: string,
  referenceInstant: Date = new Date(),
  emailInput?: InboundEmailContentInput,
) {
  const [{ context, error: contextError }, settings] = await Promise.all([
    loadServerCaptureContext(userId),
    supabaseAdmin.from('user_settings').select('timezone').eq('user_id', userId).maybeSingle(),
  ]);
  if (contextError || settings.error) {
    throw new Error('Could not load authorised Capture context.');
  }
  const graph = context.graph;
  const workspaceTimeZone = validTimeZone(timeZone) ? timeZone
    : validTimeZone(settings.data?.timezone) ? settings.data.timezone : 'UTC';
  const anchorInstant = Number.isFinite(referenceInstant.getTime()) ? referenceInstant : new Date();
  const todayIso = localDateInZone(workspaceTimeZone, anchorInstant);
  const parsed = emailInput ? parseInboundEmail(emailInput) : parseRawInboundEmail(rawText);
  // Keep the stored source untouched for audit, but run the newest authored
  // request through the same polite-request normalisation used by dragged email.
  const newestText = parsed.authoredText;
  const captureText = normalizePoliteEmailRequests(newestText.trim());
  if (!captureText) return null;
  const interpretation = interpretServerCapture({ text: captureText, todayIso, userId, context });
  if (!interpretation.proposals.length) return null;
  const resolved = resolveCaptureProposals({ rawText: captureText, proposals: interpretation.proposals, context: graph });
  const meaningfulSubject = isMeaningfulEmailSubject(parsed.subject);
  // One clear task can use a meaningful subject as its title. With several
  // actions, or without a meaningful subject, Capture's own concise summary
  // from the cleaned request stays in place.
  const canUseEmailTitle = resolved.length === 1 && meaningfulSubject;
  // Info keeps the short clean summary (or the clean authored body when no
  // summary could be made). Footer/trailer text was already removed by
  // parseInboundEmail, so informational junk never reaches Info.
  const emailInfo = (parsed.summary || parsed.authoredText).slice(0, 2000);
  const proposals = resolved.map((p) => {
    const emailTriage = p.sourceText?.trim() ? classifyEmailAct(p.sourceText) : {
      intent: 'unclear' as const, responsibility: 'unclear' as const, confidence: 0.2,
      explanation: 'The original action text is unavailable, so responsibility cannot be established.',
    };
    return {
      ...p,
      ...(canUseEmailTitle && parsed.title ? { summary: parsed.title } : {}),
      info: emailInfo,
      jobName: p.jobId ? graph.jobs.find((j) => j.id === p.jobId)?.name ?? null : null,
      // External commitments, completed updates, questions and FYI content are
      // visible for context but are never preselected as work owned by the user.
      selected: !!p.sourceText?.trim() && !['sender_commitment', 'completed_update', 'question', 'information'].includes(emailTriage.intent), status: 'pending' as const,
      idempotencyTaskId: p.idempotencyTaskId ?? randomUUID(), createdTaskId: null,
      legacyFields: { ...(p.legacyFields ?? {}), emailTriage },
    };
  });
  const id = randomUUID();
  const { data, error } = await supabaseAdmin.from('integration_proposals').insert({
    id, user_id: userId, token_id: null, source: 'email', raw_text: rawText.slice(0, 20000),
    proposals, status: 'needs_review',
  }).select('id,created_at,expires_at').single();
  if (error || !data) throw new Error('Could not stage inbound email proposals.');
  return { id: data.id, proposals, createdAt: data.created_at, expiresAt: data.expires_at };
}
