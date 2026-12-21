/**
 * Keep every capture.
 *
 * The interpretation gates mark confidence. They never decide that a person's
 * words are thrown away. When no proposal is ready, Capture stages the raw
 * words as one draft card so the dump reaches review, is saved, and can be
 * tidied there.
 *
 * This module only reshapes a review batch. It never authorises or persists a
 * write, and it never invents a date, time, job or place.
 */
import type { CaptureProposalItem } from './proposal';
import { isCaptureSignatureOnly } from './signature';

export const RAW_DRAFT_REASON = 'raw_draft';
export const RAW_DRAFT_CONFIDENCE = 0.3;
export const RAW_DRAFT_TITLE_MAX = 160;

function collapse(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/**
 * The first thing the person said, in their own words. Long dumps keep a
 * readable opening line; the full text stays on the card as evidence.
 */
export function draftTitleFromRawText(rawText: string): string {
  const first = rawText
    .split(/(?<=[.!?…])\s+|\r?\n+/)
    .map(collapse)
    .find(Boolean) ?? '';
  const title = collapse(first);
  if (!title) return 'Draft';
  if (title.length <= RAW_DRAFT_TITLE_MAX) return title;
  const cut = title.slice(0, RAW_DRAFT_TITLE_MAX);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trim();
}

function stableDraftId(rawText: string): string {
  let hash = 2166136261;
  const value = `raw-draft\u0000${rawText}`;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `capture-draft-${(hash >>> 0).toString(36)}`;
}

/**
 * One editable card that carries the whole dump. No date, time, job or place
 * is set, because the person did not state one that Dokkit understood.
 */
export function createRawDraftProposal(rawText: string): CaptureProposalItem | null {
  const text = rawText.trim();
  if (!text) return null;
  return {
    proposalId: stableDraftId(text),
    operation: 'create',
    summary: draftTitleFromRawText(text),
    sourceText: text,
    surfaceDate: null,
    dueDate: null,
    intendedTime: null,
    timeRole: 'unknown',
    bookingAsAct: false,
    triggerCondition: null,
    estimateMins: null,
    existingTaskId: null,
    jobId: null,
    locationText: null,
    blocked: false,
    blockReason: null,
    selected: true,
    status: 'pending',
    confidence: RAW_DRAFT_CONFIDENCE,
    reason: RAW_DRAFT_REASON,
    legacyFields: {
      kind: 'draft',
      rawText: text,
      actionConfidence: 'low',
    },
  };
}

/**
 * Return the proposals that must reach review.
 *
 * - Any ready proposal means the dump is already kept.
 * - Otherwise the raw draft is added first, and the blocked cards stay as
 *   separate, unselected evidence with their reason.
 */
export function ensureCaptureKept(input: {
  rawText: string;
  proposals: CaptureProposalItem[];
}): CaptureProposalItem[] {
  if (isCaptureSignatureOnly(input.rawText)) return input.proposals;
  if (input.proposals.some((proposal) => !proposal.blocked)) return input.proposals;
  const draft = createRawDraftProposal(input.rawText);
  if (!draft) return input.proposals;
  return [draft, ...input.proposals];
}
