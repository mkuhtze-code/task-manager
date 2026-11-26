import { describe, expect, it } from 'vitest';
import { interpretCapture } from '../interpret';
import { captureProposalToReviewed, reviewedProposalsToCaptureInterpretation } from '../proposal';
import { processCaptureSpeech } from '@/lib/speech/captureAdapter';
import { resolveCaptureProposals } from '../resolve';
import { extractActionClauses } from '@/lib/speech/multiClause';
import { deriveDayObjectSegments, isDayAnchorWorkRow } from '@/lib/today/dayObject';

const TODAY = '2026-11-26';
const JOBS = [
  { id: 'job-mellons', name: 'Mellons Bay', aliases: ['Mellons', 'MBay'] },
  { id: 'job-riverside', name: 'Riverside Apartments', aliases: ['Riverside', 'Riverside site'] },
  { id: 'job-harbour', name: 'Harbour View', aliases: ['Harbour', 'HV'] },
];
const PLACES = [
  { id: 'place-mellons', name: 'Mellons Bay', keywords: ['Mellons', 'MBay'] },
  { id: 'place-riverside', name: 'Riverside Apartments', keywords: ['Riverside', 'Riverside site'] },
  { id: 'place-harbour', name: 'Harbour View', keywords: ['Harbour', 'HV'] },
  { id: 'place-hobson', name: 'Hobson Street', keywords: ['Hobson'] },
];

function run(text: string) {
  return interpretCapture({
    text,
    source: 'text',
    todayIso: TODAY,
    lexicon: ['Mellons Bay', 'Riverside Apartments', 'Harbour View', 'Hobson Street'],
  });
}

function resolved(text: string) {
  const interpreted = run(text);
  return {
    interpreted,
    proposals: resolveCaptureProposals({
      rawText: text,
      proposals: interpreted.proposals,
      context: { tasks: [], jobs: JOBS, places: PLACES },
    }),
  };
}

const ADVERSARIAL_DUMPS = [
  {
    name: 'six imperative acts in one comma-led paragraph',
    text: 'Call Ben, email Sarah, invoice James, book the plumber, order fittings, send the quote.',
    min: 6,
  },
  {
    name: 'five acts with mixed date and clock anchors',
    text: 'Call Ben today at 9am, email Sarah tomorrow at 11am, invoice James Friday, book the inspection Monday, send the report Tuesday.',
    min: 5,
  },
  {
    name: 'nested negation between two positive acts',
    text: "Call Ben tomorrow, don't call Sarah, invoice James Friday.",
    min: 2,
  },
  {
    name: 'already completed sibling between live acts',
    text: 'Email the supplier today, I already called Ben, order the replacement tomorrow.',
    min: 2,
  },
  {
    name: 'speculative sibling between committed acts',
    text: 'Call Ben at 10am, maybe email Sarah later, invoice James by Friday.',
    min: 2,
  },
  {
    name: 'two distinct jobs in one dump',
    text: 'At Mellons Bay, call Ben this morning. At Riverside Apartments, invoice James this afternoon.',
    min: 2,
  },
  {
    name: 'job nickname only on first act',
    text: 'At MBay, prepare the materials tomorrow. Then call the supplier at 2pm.',
    min: 2,
  },
  {
    name: 'second job nickname only',
    text: 'Inspect the deck at HV tomorrow morning, then email the client at 3pm.',
    min: 2,
  },
  {
    name: 'place anchor without the word job',
    text: 'Pick up keys from Hobson Street after lunch, then call Ben at 2pm.',
    min: 2,
  },
  {
    name: 'today tomorrow Friday siblings',
    text: 'Call Ben today at 9am. Email Sarah tomorrow at 11am. Invoice James Friday.',
    min: 3,
  },
  {
    name: 'situational all-day job plus two timed siblings',
    text: "I'm on the tools all day today at Mellons Bay. Call Ben tomorrow at 2pm. Email Sarah Friday at 10am.",
    min: 3,
  },
  {
    name: 'two situational job anchors and a separate task',
    text: "I'm on site all day today at Mellons Bay. I'm on the tools all day tomorrow at Riverside. Invoice James Friday.",
    min: 3,
  },
  {
    name: 'relative dependency after the meeting',
    text: 'Call the client after the meeting, then send the revised quote tomorrow.',
    min: 2,
  },
  {
    name: 'relative dependency before leaving site',
    text: 'Check the measurements before I leave site, then email Sarah at 4pm.',
    min: 2,
  },
  {
    name: 'comma plus discourse markers with five acts',
    text: 'Call Ben, then drive to Mellons Bay, inspect the deck, also photograph the damage, and send the report.',
    min: 5,
  },
  {
    name: 'two job names with an action between them',
    text: 'Prepare the order for Riverside, call the electrician, then book the inspection at Harbour.',
    min: 3,
  },
] as const;

describe('Capture intelligence C3 — adversarial corpus', () => {
  it('contains at least 15 new adversarial dumps', () => {
    expect(ADVERSARIAL_DUMPS.length).toBeGreaterThanOrEqual(15);
  });

  it.each(ADVERSARIAL_DUMPS)('$name → reviewable acts and no sheet-level wall', ({ text, min }) => {
    const { interpreted, proposals } = resolved(text);
    const reviewable = proposals.filter((proposal) => !proposal.blocked && proposal.selected !== false);
    expect(reviewable.length).toBeGreaterThanOrEqual(min);
    expect(interpreted.outcome).not.toBe('none');
    expect(interpreted.outcome).not.toBe('clarify');
  });

  it('attaches each date and clock to the correct sibling in a mixed-date dump', () => {
    const { proposals } = resolved('Call Ben today at 9am. Email Sarah tomorrow at 11am. Invoice James Friday.');
    const ben = proposals.find((proposal) => /Ben/i.test(proposal.summary));
    const sarah = proposals.find((proposal) => /Sarah/i.test(proposal.summary));
    const james = proposals.find((proposal) => /James/i.test(proposal.summary));
    expect(ben).toMatchObject({ dueDate: TODAY, intendedTime: '09:00' });
    expect(sarah).toMatchObject({ dueDate: '2026-11-27', intendedTime: '11:00' });
    expect(james?.dueDate).toBe('2026-11-27');
  });

  it('never re-proposes an already-completed sibling as new work', () => {
    const { proposals } = resolved('Email the supplier today, I already called Ben, order the replacement tomorrow.');
    expect(proposals.some((proposal) => /already called Ben/i.test(proposal.sourceText ?? '') || /called Ben/i.test(proposal.summary))).toBe(false);
    expect(proposals.filter((proposal) => !proposal.blocked)).toHaveLength(2);
  });

  it('grounds two jobs independently instead of applying one global job context', () => {
    const { proposals } = resolved('At Mellons Bay, call Ben this morning. At Riverside Apartments, invoice James this afternoon.');
    const ben = proposals.find((proposal) => /Ben/i.test(proposal.summary));
    const james = proposals.find((proposal) => /James/i.test(proposal.summary));
    expect(ben?.jobId).toBe('job-mellons');
    expect(james?.jobId).toBe('job-riverside');
  });

  it('grounds nicknames and place aliases without requiring the word job', () => {
    const { proposals } = resolved('At MBay, prepare the materials tomorrow. Pick up keys from Hobson Street after lunch.');
    expect(proposals.some((proposal) => proposal.jobId === 'job-mellons')).toBe(true);
    expect(proposals.some((proposal) => proposal.locationText === 'Hobson Street')).toBe(true);
  });

  it('keeps two independently grounded job tasks in Flexible, never unplaced', () => {
    const { proposals } = resolved('At Mellons Bay, call Ben this morning. At Riverside Apartments, invoice James this afternoon.');
    const rows = proposals.map((proposal, index) => ({
      task: {
        id: 'grounded-' + index,
        text: proposal.summary,
        intended_time: proposal.intendedTime ?? null,
        surface_date: proposal.surfaceDate ?? null,
        job_id: proposal.jobId ?? null,
        location_text: proposal.locationText ?? null,
        time_role: proposal.timeRole ?? null,
        estimate_mins: proposal.estimateMins ?? 30,
      },
      remainingForThis: proposal.estimateMins ?? 30,
    })).filter((row) => !isDayAnchorWorkRow(row));
    const segments = deriveDayObjectSegments(rows, [], 0, undefined, TODAY);
    const morning = segments.find((segment) => segment.id === 'morning')?.rows ?? [];
    const afternoon = segments.find((segment) => segment.id === 'afternoon')?.rows ?? [];
    const unplaced = segments.find((segment) => segment.id === 'unplaced')?.rows ?? [];
    expect(morning.some((row) => /Ben/i.test(row.task.text ?? ''))).toBe(true);
    expect(afternoon.some((row) => /James/i.test(row.task.text ?? ''))).toBe(true);
    expect(unplaced).toHaveLength(0);
  });

  it('keeps situational anchors isolated from dated action siblings', () => {
    const { proposals } = resolved("I'm on the tools all day today at Mellons Bay. Call Ben tomorrow at 2pm. Email Sarah Friday at 10am.");
    const anchor = proposals.find((proposal) => proposal.legacyFields?.situationalDayAnchor === true);
    const ben = proposals.find((proposal) => /Ben/i.test(proposal.summary));
    const sarah = proposals.find((proposal) => /Sarah/i.test(proposal.summary));
    expect(anchor?.surfaceDate).toBe(TODAY);
    expect(ben).toMatchObject({ dueDate: '2026-11-27', intendedTime: '14:00' });
    expect(sarah).toMatchObject({ dueDate: '2026-11-27', intendedTime: '10:00' });
  });

  it('preserves relative dependency semantics when no absolute date or clock is spoken', () => {
    const after = processCaptureSpeech({
      text: 'Call the client after the meeting, then send the revised quote tomorrow.',
      todayIso: TODAY,
    });
    const before = processCaptureSpeech({
      text: 'Check the measurements before I leave site, then email Sarah at 4pm.',
      todayIso: TODAY,
    });
    const afterActs = after.pipeline.interpretation?.semantic?.acts ?? [];
    const beforeActs = before.pipeline.interpretation?.semantic?.acts ?? [];
    expect(afterActs.some((act) => act.dependency?.kind === 'after' && /meeting/i.test(act.dependency.raw))).toBe(true);
    expect(beforeActs.some((act) => act.dependency?.kind === 'before' && /leave site/i.test(act.dependency.raw))).toBe(true);
  });

  it('splits six comma-led acts without splitting a compound object list', () => {
    const clauses = extractActionClauses('Call Ben, email Sarah, invoice James, book the plumber, order fittings, send the quote.');
    expect(clauses).toHaveLength(6);
    expect(extractActionClauses('Buy cable ties, markers and screws for the van.')).toHaveLength(1);
  });

  it('does not fabricate from pure noise controls', () => {
    for (const text of ['hmm', 'later', 'um uh', 'maybe later', 'not sure']) {
      expect(run(text).proposals).toHaveLength(0);
    }
  });

  it('preserves relative dependencies on the canonical review proposal, not only the semantic trace', () => {
    const after = run('Call the client after the meeting, then send the revised quote tomorrow.');
    const before = run('Check the measurements before I leave site, then email Sarah at 4pm.');
    const client = after.proposals.find((proposal) => /client/i.test(proposal.summary));
    const measurements = before.proposals.find((proposal) => /measurements/i.test(proposal.summary));
    expect(client?.legacyFields).toMatchObject({ dependencyRaw: 'after the meeting', dependencyKind: 'after' });
    expect(measurements?.legacyFields).toMatchObject({ dependencyRaw: 'before I leave site', dependencyKind: 'before' });
    const reviewed = client ? captureProposalToReviewed(client) : null;
    const roundTrip = reviewed ? reviewedProposalsToCaptureInterpretation('Call the client after the meeting', [reviewed as never], undefined, TODAY) : null;
    expect((roundTrip?.proposals[0]?.legacyFields ?? {}) as Record<string, unknown>).toMatchObject({ dependencyRaw: 'after the meeting', dependencyKind: 'after' });
    expect(client?.intendedTime).toBeNull();
    expect(measurements?.intendedTime).toBeNull();
  });

  it('keeps repeated relative dates as distinct source occurrences for sibling clauses', () => {
    const { proposals } = resolved('Call Ben tomorrow at 9am. Email Sarah tomorrow at 11am.');
    const ben = proposals.find((proposal) => /Ben/i.test(proposal.summary));
    const sarah = proposals.find((proposal) => /Sarah/i.test(proposal.summary));
    expect(ben).toMatchObject({ dueDate: '2026-11-27', intendedTime: '09:00' });
    expect(sarah).toMatchObject({ dueDate: '2026-11-27', intendedTime: '11:00' });
  });

  it('keeps a positive act after a contrastive negated sibling', () => {
    const { interpreted, proposals } = resolved(\"Don't call Sarah, but invoice James today.\");
    expect(proposals.some((proposal) => /James/i.test(proposal.summary) && !proposal.blocked)).toBe(true);
    expect(proposals.some((proposal) => /Sarah/i.test(proposal.summary))).toBe(false);
    expect(interpreted.outcome).not.toBe('clarify');
  });

  it('does not let one speculative act suppress the positive sibling before and after it', () => {
    const { proposals } = resolved('Maybe email Sam later, but call Ben today, then invoice James Friday.');
    const ready = proposals.filter((proposal) => !proposal.blocked);
    expect(ready.some((proposal) => /Ben/i.test(proposal.summary))).toBe(true);
    expect(ready.some((proposal) => /James/i.test(proposal.summary))).toBe(true);
    expect(ready.some((proposal) => /Sam/i.test(proposal.summary))).toBe(false);
  });

  it('does not leak a job link across two job-scoped clauses', () => {
    const { proposals } = resolved('At Mellons Bay, prepare the materials. At Riverside Apartments, invoice James.');
    const materials = proposals.find((proposal) => /materials/i.test(proposal.summary));
    const invoice = proposals.find((proposal) => /James/i.test(proposal.summary));
    expect(materials?.jobId).toBe('job-mellons');
    expect(invoice?.jobId).toBe('job-riverside');
  });

});
