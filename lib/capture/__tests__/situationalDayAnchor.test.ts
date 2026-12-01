import { describe, expect, it } from 'vitest';
import { interpretCapture } from '../interpret';
import { resolveCaptureProposals } from '../resolve';

const TODAY = '2026-11-26';

describe('situational day-anchor capture', () => {
  it('turns an all-day tools commitment at a named job into a reviewable Today proposal', () => {
    const text = "I'm working on the tools all day today at Mellons Bay job";
    const interpreted = interpretCapture({ text, source: 'speech_transcript', todayIso: TODAY });
    const anchor = interpreted.proposals.find(
      (proposal) => proposal.legacyFields?.situationalDayAnchor === true,
    );
    expect(anchor).toBeDefined();
    if (!anchor) return;
    const [resolved] = resolveCaptureProposals({
      rawText: text,
      proposals: [anchor],
      context: {
        tasks: [],
        jobs: [{ id: 'job-mellons', name: 'Mellons Bay' }],
        places: [{ id: 'place-mellons', name: 'Mellons Bay' }],
      },
    });
    expect(resolved).toMatchObject({
      summary: 'Tools at Mellons Bay', surfaceDate: TODAY, timeRole: 'event',
      estimateMins: 480, locationText: 'Mellons Bay', jobId: 'job-mellons',
      blocked: false, reason: 'commitment_signal',
    });
    expect(resolved.legacyFields?.situationalDayAnchor).toBe(true);
  });

  it('turns an all-morning site commitment into a reviewable place-linked proposal', () => {
    const text = 'On site at Harbour View all morning';
    const interpreted = interpretCapture({ text, source: 'text', todayIso: TODAY });
    expect(interpreted.proposals).toHaveLength(1);
    expect(interpreted.proposals[0]).toMatchObject({
      summary: 'On site at Harbour View', surfaceDate: TODAY, timeRole: 'event',
      estimateMins: 240, locationText: 'Harbour View', blocked: false,
      reason: 'commitment_signal',
    });
  });

  it('does not invent an anchor for a genuinely vague dump', () => {
    const interpreted = interpretCapture({ text: 'stuff later', source: 'text', todayIso: TODAY });
    expect(interpreted.proposals).toHaveLength(0);
    expect(['none', 'clarify']).toContain(interpreted.outcome);
  });

  it.each([
    'Maybe I will be on site all day at Harbour View',
    "Perhaps I'll be on the tools all day at Harbour View tomorrow",
    'Possibly I am tied up all day at Harbour View',
  ])('keeps speculative day language out of the review queue: %s', (text) => {
    const interpreted = interpretCapture({ text, source: 'text', todayIso: TODAY });
    if (interpreted.proposals.length) {
      throw new Error('Unexpected speculative proposals: ' + JSON.stringify(interpreted.proposals.map(({ summary, sourceText, reason, legacyFields }) => ({ summary, sourceText, reason, legacyFields }))));
    }
    expect(interpreted.proposals).toHaveLength(0);
  });

  it('keeps unrelated positive actions while discarding a speculative site anchor', () => {
    const interpreted = interpretCapture({
      text: 'Maybe I will be on site all day at Harbour View. Call Ben tomorrow.',
      source: 'text', todayIso: TODAY,
    });
    expect(interpreted.proposals.some((proposal) => /Ben/i.test(proposal.summary))).toBe(true);
    expect(interpreted.proposals.some((proposal) => /Harbour View|on site/i.test(proposal.summary))).toBe(false);
  });
});
