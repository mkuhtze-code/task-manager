import { createHash, randomUUID } from 'node:crypto';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { resolveCaptureProposals } from '@/lib/capture/resolve';
import { interpretServerCapture, loadServerCaptureContext } from '@/lib/capture/serverCapture';
import { normalizePoliteEmailRequests } from '@/lib/capture/parseDroppedEmail';
import { ensureCaptureKept } from '@/lib/capture/draftFallback';
import type { CaptureProposalItem } from '@/lib/capture/proposal';

export type CaptureIngressSource = 'email' | 'native' | 'shared_record' | 'meeting_voice';

export type CaptureProvenance = {
  sourceLabel: string;
  lines?: string[];
};

export type CaptureAttachmentLink = {
  id?: string;
  filename: string;
  content_type: string;
  extraction_status: 'extracted' | 'unsupported' | 'failed';
  extracted_text: string;
  inbound_message_id?: string;
  storage_path?: string;
};

export type CaptureStageProfile = {
  info: (proposal: CaptureProposalItem) => string;
  summary?: (proposal: CaptureProposalItem, proposalCount: number) => string | undefined;
  selected?: (proposal: CaptureProposalItem) => boolean;
  legacyFields?: (proposal: CaptureProposalItem) => Record<string, unknown>;
};

export function provenanceBlock(provenance: CaptureProvenance): string {
  return [`Captured from: ${provenance.sourceLabel}`, ...(provenance.lines ?? [])]
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
}

export function describeAttachment(attachment: Pick<CaptureAttachmentLink, 'filename' | 'content_type' | 'extraction_status'>): string {
  const name = attachment.filename || 'attachment';
  if (attachment.extraction_status === 'extracted') return `Attachment: ${name} (stored; text used for understanding)`;
  if (attachment.extraction_status === 'failed') return `Attachment: ${name} (stored; text extraction failed, so no text was used)`;
  return `Attachment: ${name} (stored; text could not be read, so no text was used)`;
}

export function buildAttachmentUnderstandingText(
  baseText: string,
  attachments: Array<Pick<CaptureAttachmentLink, 'filename' | 'extracted_text'>>,
): string {
  const readable = attachments
    .filter((attachment) => attachment.extracted_text.trim())
    .map((attachment) => `Attachment ${attachment.filename}:\n${attachment.extracted_text.trim()}`)
    .join('\n\n');
  if (!readable) return baseText.trim();
  return [baseText.trim(), readable].filter(Boolean).join('\n\n');
}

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

/**
 * The single server-side entry into the Capture review ledger.
 * Web, email, native Android, shared records and meeting voice notes all use
 * the same authorised context, interpretation, resolution and proposal shape.
 * Nothing is written to tasks here; review and commit stay the only writer.
 */
export async function stageCapture(args: {
  userId: string;
  rawText: string;
  source: CaptureIngressSource;
  captureText?: string;
  timeZone?: string;
  referenceInstant?: Date;
  batchId?: string;
  provenance: CaptureProvenance;
  profile?: CaptureStageProfile;
  keepRawDraft?: boolean;
}) {
  const [{ context, error: contextError }, settings] = await Promise.all([
    loadServerCaptureContext(args.userId),
    supabaseAdmin.from('user_settings').select('timezone').eq('user_id', args.userId).maybeSingle(),
  ]);
  if (contextError || settings.error) {
    throw new Error('Could not load authorised Capture context.');
  }
  const graph = context.graph;
  const workspaceTimeZone = validTimeZone(args.timeZone) ? args.timeZone
    : validTimeZone(settings.data?.timezone) ? settings.data.timezone : 'UTC';
  const anchorInstant = args.referenceInstant && Number.isFinite(args.referenceInstant.getTime())
    ? args.referenceInstant : new Date();
  const todayIso = localDateInZone(workspaceTimeZone, anchorInstant);
  const captureText = normalizePoliteEmailRequests((args.captureText ?? args.rawText).trim());
  if (!captureText) return null;
  const interpretation = interpretServerCapture({ text: captureText, todayIso, userId: args.userId, context });
  let proposalsForReview = interpretation.proposals;
  if (args.keepRawDraft) {
    proposalsForReview = ensureCaptureKept({ rawText: captureText, proposals: proposalsForReview });
  }
  if (!proposalsForReview.length) return null;
  const resolved = resolveCaptureProposals({ rawText: captureText, proposals: proposalsForReview, context: graph });
  const provenance = provenanceBlock(args.provenance);
  const profile = args.profile;
  const proposals = resolved.map((proposal) => {
    const baseInfo = profile ? profile.info(proposal) : captureText.slice(0, 2000);
    const summary = profile?.summary?.(proposal, resolved.length);
    const legacy = profile?.legacyFields?.(proposal);
    return {
      ...proposal,
      ...(summary ? { summary } : {}),
      info: [baseInfo.trim(), provenance].filter(Boolean).join('\n\n'),
      jobName: proposal.jobId ? graph.jobs.find((job) => job.id === proposal.jobId)?.name ?? null : null,
      selected: profile?.selected ? profile.selected(proposal) : true,
      status: 'pending' as const,
      idempotencyTaskId: proposal.idempotencyTaskId ?? randomUUID(),
      createdTaskId: null,
      ...(legacy ? { legacyFields: { ...(proposal.legacyFields ?? {}), ...legacy } } : {}),
    } as CaptureProposalItem & { jobName: string | null };
  });
  const id = args.batchId ?? randomUUID();
  const { data, error } = await supabaseAdmin.from('integration_proposals').insert({
    id,
    user_id: args.userId,
    token_id: null,
    source: args.source,
    raw_text: args.rawText.slice(0, 20000),
    proposals,
    status: 'needs_review',
  }).select('id,created_at,expires_at').single();
  if (error) {
    if (args.batchId && error.code === '23505') {
      const { data: existing } = await supabaseAdmin
        .from('integration_proposals')
        .select('id,created_at,expires_at,proposals')
        .eq('id', id).eq('user_id', args.userId).maybeSingle();
      if (existing) {
        return {
          id: existing.id,
          proposals: existing.proposals as CaptureProposalItem[],
          createdAt: existing.created_at,
          expiresAt: existing.expires_at,
          duplicate: true,
        };
      }
    }
    throw new Error('Could not stage capture proposals.');
  }
  if (!data) throw new Error('Could not stage capture proposals.');
  return { id: data.id, proposals, createdAt: data.created_at, expiresAt: data.expires_at, duplicate: false };
}

/** Stable server batch ID for one client capture retry. */
export function batchIdForRequest(requestId: string): string {
  const hex = createHash('sha256').update(`dokkit-capture:${requestId}`).digest('hex');
  const variant = ((parseInt(hex.slice(16, 18), 16) & 0x3f) | 0x80).toString(16).padStart(2, '0');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(18, 20)}-${hex.slice(20, 32)}`;
}
