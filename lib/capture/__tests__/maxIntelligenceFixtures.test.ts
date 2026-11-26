import { describe, expect, it } from 'vitest';
import { cleanCaptureTranscript } from '../cleanTranscript';
import { interpretCapture } from '../interpret';
import { resolveCaptureProposals } from '../resolve';

const TODAY = '2026-11-26';

function run(text: string, source: 'text' | 'speech_transcript' = 'text', lexicon: string[] = []) {
  return interpretCapture({ text, source, todayIso: TODAY, lexicon });
}

function shape(result: ReturnType<typeof run>) {
  return {
    outcome: result.outcome,
    proposals: result.proposals.map((proposal) => ({
      operation: proposal.operation,
      summary: proposal.summary,
      sourceText: proposal.sourceText,
      surfaceDate: proposal.surfaceDate,
      dueDate: proposal.dueDate,
      intendedTime: proposal.intendedTime,
      timeRole: proposal.timeRole,
      estimateMins: proposal.estimateMins,
      jobId: proposal.jobId,
      locationText: proposal.locationText,
      blocked: proposal.blocked,
      reason: proposal.reason,
    })),
  };
}

describe('Capture maximum-intelligence golden dump battery', () => {
  it('stages all-day tools at a named job as a situational event', () => {
    const text = "I'm on the tools all day today at Mellons Bay job";
    const result = run(text);
    expect(result.proposals.some((proposal) => proposal.timeRole === 'event' &&
      proposal.surfaceDate === TODAY && /Mellons Bay/i.test(proposal.summary))).toBe(true);
    const grounded = resolveCaptureProposals({
      rawText: text,
      proposals: result.proposals,
      context: {
        tasks: [],
        jobs: [{ id: 'job-mellons', name: 'Mellons Bay' }],
        places: [{ id: 'place-mellons', name: 'Mellons Bay' }],
      },
    });
    expect(grounded.some((proposal) => proposal.jobId === 'job-mellons')).toBe(true);
    expect(grounded.every((proposal) => !proposal.blocked)).toBe(true);
  });

  it('keeps a call and ordered travel/site sequence as two reviewable acts', () => {
    const result = run('Call Jordan tomorrow 2pm about warranties. Office first before heading to Mellons Bay tomorrow morning for the site check.');
    expect(result.proposals.length).toBeGreaterThanOrEqual(2);
    expect(result.proposals[0]).toMatchObject({ dueDate: '2026-11-27', intendedTime: '14:00', blocked: false });
    expect(result.proposals.some((proposal) =>
      /Mellons Bay/i.test(proposal.summary) && proposal.locationText === 'Mellons Bay'
    )).toBe(true);
  });

  it('turns a short place plus day into an editable context proposal', () => {
    const result = run('Mellons Bay tomorrow');
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]).toMatchObject({
      summary: 'Mellons Bay',
      surfaceDate: '2026-11-27',
      locationText: 'Mellons Bay',
      selected: true,
      blocked: false,
    });
  });

  it('turns a short verb, person and clock into a proposal without clarification', () => {
    const result = run('call Jordan 2pm');
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]).toMatchObject({ intendedTime: '14:00', blocked: false });
    expect(result.outcome).toBe('single');
  });

  it('recovers five independent acts from a messy operational paragraph', () => {
    const text = 'Call Ben before lunch. Email Sarah after smoko. Invoice James by Friday. Drive to Mellons Bay tomorrow morning. Pick up the tools at the depot this afternoon.';
    const result = run(text);
    expect(result.proposals.filter((proposal) => !proposal.blocked)).toHaveLength(5);
    expect(result.proposals.map((proposal) => proposal.summary.toLowerCase())).toEqual(
      expect.arrayContaining(['call ben', 'email sarah', 'invoice james'])
    );
  });

  it('cleans fillers and explicit date correction before interpreting the same three acts', () => {
    const raw = 'Um call Ben Friday… actually Thursday, then uh email Sarah after smoko, and also invoice James by next week.';
    const cleaned = cleanCaptureTranscript(raw);
    // Filler removal preserves the speaker's original casing.
    expect(cleaned).toContain('call Ben Thursday');
    expect(cleaned).not.toMatch(/Friday.*actually/i);
    expect(cleaned).toContain('then');
    expect(cleaned).toContain('after smoko');
    const result = run(cleaned, 'speech_transcript');
    expect(result.proposals.filter((proposal) => !proposal.blocked).length).toBeGreaterThanOrEqual(3);
    expect(result.proposals.some((proposal) => /Ben/i.test(proposal.summary) && /Thursday/i.test(proposal.sourceText ?? ''))).toBe(true);
    expect(result.proposals.every((proposal) => !proposal.blocked)).toBe(true);
  });

  it('keeps mixed day-parts attached to their own job/place acts', () => {
    const text = 'At Riverside Apartments job, call Sarah this morning. Pick up the keys from Hobson Street after lunch. Email James this evening.';
    const result = run(text);
    expect(result.proposals.filter((proposal) => !proposal.blocked)).toHaveLength(3);
    const grounded = resolveCaptureProposals({
      rawText: text,
      proposals: result.proposals,
      context: {
        tasks: [],
        jobs: [{ id: 'job-riverside', name: 'Riverside Apartments', aliases: ['Riverside'] }],
        places: [{ id: 'place-hobson', name: 'Hobson Street', keywords: ['Hobson'] }],
      },
    });
    expect(grounded.some((proposal) => proposal.jobId === 'job-riverside')).toBe(true);
    expect(grounded.some((proposal) => proposal.locationText === 'Hobson Street')).toBe(true);
    expect(grounded.map((proposal) => proposal.intendedTime)).toEqual(
      expect.arrayContaining(['09:00', '12:00', '18:00'])
    );
  });

  it('preserves a positive sibling beside negated and already-completed speech', () => {
    const result = run("Call Ben tomorrow. Don't call Sarah. I already emailed James.");
    expect(result.proposals.some((proposal) => /Ben/i.test(proposal.summary) && !proposal.blocked)).toBe(true);
    expect(result.proposals.some((proposal) => /Sarah|James/i.test(proposal.summary))).toBe(false);
    expect(result.outcome).toBe('single');
  });

  it('keeps a strong act reviewable beside a weak speculative sibling', () => {
    const result = run('Call Ben tomorrow. Maybe email Sarah later.');
    expect(result.proposals.some((proposal) => /Ben/i.test(proposal.summary) && !proposal.blocked)).toBe(true);
    expect(result.proposals.some((proposal) => /Sarah/i.test(proposal.summary))).toBe(false);
    expect(result.outcome).toBe('single');
  });

  it.each(['hmm', 'later', 'um uh', ''])('does not fabricate work from pure noise: %s', (text) => {
    const result = run(text);
    expect(result.proposals).toHaveLength(0);
    expect(['none', 'clarify']).toContain(result.outcome);
  });

  it('runs typed and speech-origin text through the same workspace cleanup and lexicon pass', () => {
    const raw = 'Um meet Hobsen Street tomorrow';
    const typed = run(raw, 'text', ['Hobson Street']);
    const speech = run(raw, 'speech_transcript', ['Hobson Street']);
    expect(shape(typed)).toEqual(shape(speech));
    expect(typed.proposals.some((proposal) => proposal.summary.includes('Hobson Street'))).toBe(true);
    expect(typed.proposals.some((proposal) => proposal.summary.includes('Hobsen Street'))).toBe(false);
  });

  it('keeps a situational all-day anchor on its own date when later acts mention other dates', () => {
    const result = run("I'm on the tools all day today at Mellons Bay job. Call Jordan tomorrow 2pm. Invoice James Friday.");
    const anchor = result.proposals.find((proposal) => proposal.legacyFields?.situationalDayAnchor === true);
    console.log('DAY_ANCHOR_DEBUG', JSON.stringify(result.proposals.map(({ summary, sourceText, dueDate, intendedTime, timeRole }) => ({ summary, sourceText, dueDate, intendedTime, timeRole }))));
    expect(anchor).toMatchObject({ surfaceDate: TODAY, timeRole: 'event', estimateMins: 480 });
    expect(result.proposals.some((proposal) => proposal.summary.includes('Call Jordan') && proposal.dueDate === '2026-11-27' && proposal.intendedTime === '14:00')).toBe(true);
    expect(result.proposals.some((proposal) => proposal.summary.includes('Invoice James') && proposal.dueDate === '2026-11-27')).toBe(true);
  });

  it('keeps multiple situational work frames and their dates as separate proposals', () => {
    const result = run("I'm on the tools all day today at Mellons Bay job. I'm on site all day tomorrow at Riverside Apartments job.");
    const anchors = result.proposals.filter((proposal) => proposal.legacyFields?.situationalDayAnchor === true);
    expect(anchors).toHaveLength(2);
    expect(anchors.map((proposal) => proposal.surfaceDate)).toEqual([TODAY, '2026-11-27']);
    expect(anchors.map((proposal) => proposal.summary)).toEqual([
      'Tools at Mellons Bay',
      'On site at Riverside Apartments',
    ]);
  });

  it('keeps typed and speech-origin proposal facets identical for every substantive fixture', () => {
    const fixtures = [
      'Mellons Bay tomorrow',
      'call Jordan 2pm',
      'Call Ben before lunch. Email Sarah after smoko. Invoice James by Friday.',
      cleanCaptureTranscript('Um call Ben Friday… actually Thursday, then uh email Sarah after smoko.'),
      'Call Ben tomorrow. Don’t call Sarah. I already emailed James.',
    ];
    for (const text of fixtures) {
      expect(shape(run(text, 'speech_transcript'))).toEqual(shape(run(text, 'text')));
    }
  });
});
