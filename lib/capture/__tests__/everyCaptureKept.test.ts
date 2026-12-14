import { describe, expect, it } from 'vitest';
import { interpretCapture } from '../interpret';
import {
  RAW_DRAFT_REASON,
  createRawDraftProposal,
  draftTitleFromRawText,
  ensureCaptureKept,
} from '../draftFallback';
import type { CaptureProposalItem } from '../proposal';

const TODAY = '2026-12-14';

function blockedCard(summary: string): CaptureProposalItem {
  return {
    proposalId: `blocked-${summary}`,
    operation: 'create',
    summary,
    sourceText: summary,
    blocked: true,
    blockReason: 'speculative_not_commitment',
    selected: false,
    status: 'excluded',
  };
}

describe('every capture is kept', () => {
  it('keeps a noise dump as one draft card', () => {
    const rawText = 'hmm';
    const interpretation = interpretCapture({ text: rawText, source: 'text', todayIso: TODAY });
    // The gate still marks the dump as having no action.
    expect(interpretation.proposals).toHaveLength(0);

    const kept = ensureCaptureKept({ rawText, proposals: interpretation.proposals });

    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({
      summary: 'hmm',
      sourceText: 'hmm',
      blocked: false,
      selected: true,
      reason: RAW_DRAFT_REASON,
    });
  });

  it('keeps a question as a draft instead of stopping capture', () => {
    const rawText = 'What did I do about the Riverside quote?';
    const interpretation = interpretCapture({ text: rawText, source: 'text', todayIso: TODAY });
    const kept = ensureCaptureKept({ rawText, proposals: interpretation.proposals });

    expect(kept.some((proposal) => !proposal.blocked)).toBe(true);
    expect(kept[0].sourceText).toBe(rawText);
  });

  it('never invents a date, time, job, place or estimate on the draft', () => {
    const draft = createRawDraftProposal('Sort out the thing with the trailer sometime');

    expect(draft).toMatchObject({
      surfaceDate: null,
      dueDate: null,
      intendedTime: null,
      jobId: null,
      locationText: null,
      estimateMins: null,
      timeRole: 'unknown',
      confidence: 0.3,
    });
  });

  it('keeps blocked cards as separate evidence beside the draft', () => {
    const rawText = 'Maybe I will call Ben later';
    const kept = ensureCaptureKept({ rawText, proposals: [blockedCard('Maybe I will call Ben later')] });

    expect(kept).toHaveLength(2);
    expect(kept[0].reason).toBe(RAW_DRAFT_REASON);
    expect(kept[0].blocked).toBe(false);
    expect(kept[1].blocked).toBe(true);
    expect(kept[1].selected).toBe(false);
  });

  it('does not add a draft when a ready card already exists', () => {
    const rawText = 'Call Ben tomorrow';
    const interpretation = interpretCapture({ text: rawText, source: 'text', todayIso: TODAY });
    const kept = ensureCaptureKept({ rawText, proposals: interpretation.proposals });

    expect(kept).toBe(interpretation.proposals);
    expect(kept.some((proposal) => proposal.reason === RAW_DRAFT_REASON)).toBe(false);
  });

  it('uses the first sentence as the title and keeps the whole dump as evidence', () => {
    const rawText = 'The roof flashing is loose. Call Ben about it. Also order screws.';
    const draft = createRawDraftProposal(rawText);

    expect(draft?.summary).toBe('The roof flashing is loose.');
    expect(draft?.sourceText).toBe(rawText);
  });

  it('keeps a long opening line readable', () => {
    const title = draftTitleFromRawText(`${'word '.repeat(80)}end`);
    expect(title.length).toBeLessThanOrEqual(160);
    expect(title.endsWith(' ')).toBe(false);
  });

  it('returns nothing for empty text', () => {
    expect(createRawDraftProposal('   ')).toBeNull();
    expect(ensureCaptureKept({ rawText: '   ', proposals: [] })).toEqual([]);
  });
});
