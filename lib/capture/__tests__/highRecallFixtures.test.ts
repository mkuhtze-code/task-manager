import { describe, expect, it } from 'vitest';
import { interpretCapture } from '../interpret';
import {
  situationalDayAnchorToCaptureProposal,
  speechResultToCaptureInterpretation,
} from '../proposal';
import { processCaptureSpeech } from '@/lib/speech/captureAdapter';
import { resolveCaptureProposals } from '../resolve';

const TODAY = '2026-11-26';

const FIXTURES = [
  { label: 'all-day tools at job', text: "I'm working on the tools all day today at Mellons Bay job", actionable: true, min: 1 },
  { label: 'call plus ordered travel', text: 'Call Jordan tomorrow 2pm about warranties. Office first then Mellons Bay tomorrow morning.', actionable: true, min: 2 },
  { label: 'place plus date', text: 'Mellons Bay tomorrow', actionable: true, min: 1 },
  { label: 'invoice James', text: 'invoice James', actionable: true, min: 1 },
  { label: 'call Sarah', text: 'call Sarah', actionable: true, min: 1 },
  { label: 'stuff later', text: 'stuff later', actionable: false, min: 0 },
  { label: 'hmm', text: 'hmm', actionable: false, min: 0 },
  {
    label: 'messy multi-act day dump',
    text: "I'm working on the tools all day today at Mellons Bay job. Call Jordan tomorrow at 2pm about warranties. Office first then Mellons Bay tomorrow morning for the site check. Invoice James before Friday. Email the Riverside Apartments job contact after smoko. Riverside Apartments job after smoko.",
    actionable: true,
    min: 5,
  },
] as const;

function legacyProposalCount(text: string): number {
  const speech = processCaptureSpeech({ text, todayIso: TODAY });
  const eligible = speech.proposals.filter((proposal) =>
    !proposal.blocked &&
    ['positive_action', 'commitment_signal', 'targets_existing_context'].includes(proposal.reason)
  ).length;
  return eligible + (situationalDayAnchorToCaptureProposal(text, TODAY) ? 1 : 0);
}

describe('Capture high-recall deterministic fixture battery', () => {
  it.each(FIXTURES)('$label → $min reviewable proposal(s)', ({ text, actionable, min }) => {
    const result = interpretCapture({ text, source: 'text', todayIso: TODAY });
    const reviewable = result.proposals.filter((proposal) => !proposal.blocked);
    expect(reviewable.length).toBeGreaterThanOrEqual(min);
    if (actionable) {
      expect(result.outcome).not.toBe('none');
      expect(result.outcome).not.toBe('clarify');
      expect(reviewable.every((proposal) => proposal.selected !== false)).toBe(true);
    } else {
      expect(result.proposals).toHaveLength(0);
      expect(['none', 'clarify']).toContain(result.outcome);
    }
  });

  it('keeps the all-day tools proposal distinct and links the Mellons Bay job/place', () => {
    const text = FIXTURES[0].text;
    const result = interpretCapture({ text, source: 'speech_transcript', todayIso: TODAY });
    const anchor = result.proposals.find((proposal) => proposal.legacyFields?.situationalDayAnchor === true);
    expect(anchor).toMatchObject({
      summary: 'Tools at Mellons Bay',
      surfaceDate: TODAY,
      timeRole: 'event',
      estimateMins: 480,
      blocked: false,
    });
    const [resolved] = resolveCaptureProposals({
      rawText: text,
      proposals: anchor ? [anchor] : [],
      context: {
        tasks: [],
        jobs: [{ id: 'job-mellons', name: 'Mellons Bay' }],
        places: [{ id: 'place-mellons', name: 'Mellons Bay' }],
      },
    });
    expect(resolved).toMatchObject({ jobId: 'job-mellons', locationText: 'Mellons Bay' });
  });

  it('splits the Jordan call and the office-first Mellons Bay travel context', () => {
    const result = interpretCapture({ text: FIXTURES[1].text, source: 'text', todayIso: TODAY });
    expect(result.proposals).toHaveLength(2);
    expect(result.proposals[0]).toMatchObject({ intendedTime: '14:00', dueDate: '2026-11-27' });
    expect(result.proposals[1]).toMatchObject({
      summary: expect.stringContaining('Office first then Mellons Bay'),
      surfaceDate: '2026-11-27',
      intendedTime: '09:00',
      locationText: 'Mellons Bay',
      reason: 'context_anchor',
      blocked: false,
    });
  });

  it('treats a bare date as a usable day anchor, but not scene-setting weekday prose', () => {
    const tomorrow = interpretCapture({ text: 'tomorrow', source: 'text', todayIso: TODAY });
    expect(tomorrow.proposals).toHaveLength(1);
    expect(tomorrow.proposals[0]).toMatchObject({ summary: 'Work', surfaceDate: '2026-11-27', reason: 'context_anchor', blocked: false });
    const scene = interpretCapture({ text: 'Thursday is getting complicated', source: 'text', todayIso: TODAY });
    expect(scene.proposals).toHaveLength(0);
  });

  it('turns a place plus date into a selected, editable context proposal', () => {
    const result = interpretCapture({ text: FIXTURES[2].text, source: 'text', todayIso: TODAY });
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]).toMatchObject({
      summary: 'Mellons Bay',
      surfaceDate: '2026-11-27',
      locationText: 'Mellons Bay',
      confidence: 0.46,
      reason: 'context_anchor',
      selected: true,
      blocked: false,
    });
  });

  it.each([FIXTURES[3], FIXTURES[4]])('keeps short action phrase reviewable: $text', ({ text }) => {
    const result = interpretCapture({ text, source: 'text', todayIso: TODAY });
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0].blocked).toBe(false);
  });

  it('keeps an ambiguous concrete action as a low-confidence card rather than a sheet stop', () => {
    const result = speechResultToCaptureInterpretation({
      rawText: 'Call Jordan',
      outcome: 'ASK_CLARIFICATION',
      uiMode: 'ask_clarification',
      proposals: [{
        actId: 'ambiguous-call',
        kind: 'action',
        summary: 'Call Jordan',
        actionVerb: 'call',
        objectText: 'Jordan',
        polarity: 'positive',
        blocked: true,
        reason: 'ambiguous_reference',
      }],
      decision: { actDecisions: [{ actId: 'ambiguous-call', action: 'ask_user', blocked: true, reason: 'ambiguous_reference' }] },
      pipeline: { interpretation: { semantic: { acts: [{ id: 'ambiguous-call', rawSpan: 'Call Jordan' }] } } },
    }, TODAY);
    expect(result.outcome).toBe('single');
    expect(result.proposals[0]).toMatchObject({
      blocked: false,
      confidence: 0.46,
      reason: 'positive_action_low_confidence',
    });
  });

  it('isolates each act date and maps implicit day-parts to a period clock', () => {
    const result = interpretCapture({
      text: 'Call Jordan tomorrow at 2pm. Email Sarah next Friday at 10am.',
      source: 'text',
      todayIso: TODAY,
    });
    expect(result.proposals).toHaveLength(2);
    expect(result.proposals[0].dueDate).not.toBe(result.proposals[1].dueDate);
    expect(result.proposals.map((proposal) => proposal.intendedTime)).toEqual(['14:00', '10:00']);

    const afternoon = interpretCapture({
      text: 'Call Sarah this afternoon',
      source: 'text',
      todayIso: TODAY,
    });
    expect(afternoon.proposals[0]).toMatchObject({ dueDate: TODAY, intendedTime: '15:00' });

    const smoko = interpretCapture({
      text: 'Call Sarah after smoko',
      source: 'text',
      todayIso: TODAY,
    });
    expect(smoko.proposals[0]).toMatchObject({ dueDate: TODAY, intendedTime: '10:00' });
  });

  it('keeps newline-separated Claude instructions as independent task proposals', () => {
    const text = [
      'Remind me to call Dana about the test invoice tomorrow at 9am',
      'Order 20 roofing screws for Glade Place, about 10 minutes, on Friday',
      'Pick up sample flashing from Bunnings Albany at 2pm today for Zelo',
      'Email Priya the test quote by 5pm Thursday',
      'Call Sam about the gutter measurements for Munstead Place next Monday for 30 minutes',
    ].join('\n');
    for (const source of ['text', 'speech_transcript'] as const) {
      const result = interpretCapture({ text, source, todayIso: TODAY });
      console.info('CAPTURE_DURATION_DEBUG', JSON.stringify({
        source,
        proposals: result.proposals.filter((proposal) => /Sam|roofing screws/i.test(proposal.summary)).map((proposal) => ({
          summary: proposal.summary,
          sourceText: proposal.sourceText ?? null,
          estimateMins: proposal.estimateMins ?? null,
          objectText: proposal.legacyFields?.objectText ?? null,
          actionVerb: proposal.legacyFields?.actionVerb ?? null,
        })),
      }));
      expect(result.proposals.some((proposal) =>
        /Dana/i.test(proposal.summary) && /roofing screws/i.test(proposal.summary)
      )).toBe(false);
      expect(result.proposals.some((proposal) => /Dana/i.test(proposal.summary))).toBe(true);
      expect(result.proposals.some((proposal) => /roofing screws/i.test(proposal.summary))).toBe(true);
      const screws = result.proposals.find((proposal) => /roofing screws/i.test(proposal.summary));
      expect(screws?.estimateMins).toBe(10);
      const sam = result.proposals.find((proposal) => /Sam/i.test(proposal.summary));
      if (sam?.estimateMins !== 30) {
        throw new Error('Expected Sam estimate 30; debug=' + JSON.stringify({
          source,
          sam: sam ? {
            summary: sam.summary,
            sourceText: sam.sourceText ?? null,
            estimateMins: sam.estimateMins ?? null,
            legacyFields: sam.legacyFields ?? {},
          } : null,
          all: result.proposals.map((proposal) => ({
            summary: proposal.summary,
            sourceText: proposal.sourceText ?? null,
            estimateMins: proposal.estimateMins ?? null,
          })),
        }));
      }
      expect(sam?.summary).not.toMatch(/\bnext$/i);
      expect(sam?.estimateMins, JSON.stringify({
        source,
        sam: sam ? {
          summary: sam.summary,
          sourceText: sam.sourceText ?? null,
          estimateMins: sam.estimateMins ?? null,
          legacyFields: sam.legacyFields ?? {},
        } : null,
        all: result.proposals.map((proposal) => ({
          summary: proposal.summary,
          sourceText: proposal.sourceText ?? null,
          estimateMins: proposal.estimateMins ?? null,
        })),
      })).toBe(30);
    }
  });

  it('keeps estimates attached to the correct instruction when a person appears on multiple lines', () => {
    const text = [
      'Call Sam about the gutter measurements for Munstead Place for 30 minutes',
      'Email Sam the revised quote for Riverside Apartments for 45 minutes',
    ].join('\n');
    for (const source of ['text', 'speech_transcript'] as const) {
      const result = interpretCapture({ text, source, todayIso: TODAY });
      const gutter = result.proposals.find((proposal) => /gutter measurements/i.test(proposal.summary));
      const quote = result.proposals.find((proposal) => /revised quote/i.test(proposal.summary));
      expect(gutter?.estimateMins).toBe(30);
      expect(quote?.estimateMins).toBe(45);
    }
  });

  it('captures a replacement action, one-hour estimate and numbered street address', () => {
    const result = interpretCapture({
      text: 'Replace the barge flashing at 897 Ridge Road, Riverhead tomorrow for about 1 hour.',
      source: 'text',
      todayIso: TODAY,
    });
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]).toMatchObject({
      timeRole: 'act',
      dueDate: '2026-11-27',
      estimateMins: 60,
      locationText: '897 Ridge Road, Riverhead',
      reason: 'positive_action',
      blocked: false,
      legacyFields: expect.objectContaining({ explicitAddress: true }),
    });
    expect(result.proposals[0].summary).not.toMatch(/tomorrow|1 hour/i);
  });

  it('does not let negated or already-done sibling lines block a real action', () => {
    const result = interpretCapture({
      text: "Call Ben tomorrow. Don't call Sarah. I already emailed James.",
      source: 'text',
      todayIso: TODAY,
    });
    expect(result.proposals.some((proposal) => proposal.summary.toLowerCase().includes('ben'))).toBe(true);
    expect(result.proposals.some((proposal) => proposal.summary.toLowerCase().includes('sarah'))).toBe(false);
    expect(result.proposals.some((proposal) => proposal.summary.toLowerCase().includes('james'))).toBe(false);
  });

  it('reports fixture recall and multi-act proposal density for the PR metrics', () => {
    const actionable = FIXTURES.filter((fixture) => fixture.actionable);
    const legacyReviewCount = FIXTURES.filter((fixture) => legacyReviewCountFor(fixture.text)).length;
    const newReviewCount = FIXTURES.filter((fixture) =>
      interpretCapture({ text: fixture.text, source: 'text', todayIso: TODAY }).proposals.some((proposal) => !proposal.blocked)
    ).length;
    const multi = [FIXTURES[1], FIXTURES[7]];
    const legacyAverage = multi.reduce((sum, fixture) => sum + legacyProposalCount(fixture.text), 0) / multi.length;
    const newAverage = multi.reduce((sum, fixture) =>
      sum + interpretCapture({ text: fixture.text, source: 'text', todayIso: TODAY }).proposals.filter((proposal) => !proposal.blocked).length, 0
    ) / multi.length;
    const metrics = {
      fixtures: FIXTURES.length,
      legacyReviewWithoutClarification: legacyReviewCount + '/' + FIXTURES.length,
      newReviewWithoutClarification: newReviewCount + '/' + FIXTURES.length,
      actionableFixtureRecall: FIXTURES.filter((fixture) => fixture.actionable && interpretCapture({ text: fixture.text, source: 'text', todayIso: TODAY }).proposals.some((proposal) => !proposal.blocked)).length + '/' + actionable.length,
      legacyAverageProposalsPerMultiActDump: Number(legacyAverage.toFixed(2)),
      newAverageProposalsPerMultiActDump: Number(newAverage.toFixed(2)),
      intentionalNoiseBlocks: FIXTURES.filter((fixture) => !fixture.actionable).length,
    };
    process.stdout.write('CAPTURE_HIGH_RECALL_METRICS ' + JSON.stringify(metrics) + '\\n');
    expect(newReviewCount).toBeGreaterThan(legacyReviewCount);
    expect(newAverage).toBeGreaterThan(legacyAverage);
  });
});

function legacyReviewCountFor(text: string): boolean {
  const speech = processCaptureSpeech({ text, todayIso: TODAY });
  const eligible = speech.proposals.filter((proposal) =>
    !proposal.blocked &&
    ['positive_action', 'commitment_signal', 'targets_existing_context'].includes(proposal.reason)
  ).length;
  const anchor = situationalDayAnchorToCaptureProposal(text, TODAY);
  const count = eligible + (anchor ? 1 : 0);
  if (anchor) return count > 0;
  if (speech.outcome === 'CREATE_MULTIPLE_TASKS') return count > 1;
  return ['CREATE_TASK', 'UPDATE_EXISTING_CONTEXT'].includes(speech.outcome) && count === 1;
}
