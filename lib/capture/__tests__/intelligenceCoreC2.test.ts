import { describe, expect, it } from 'vitest';
import { interpretCapture } from '../interpret';
import { resolveCaptureProposals } from '../resolve';
import { isDayAnchorWorkRow, deriveDayObjectSegments } from '@/lib/today/dayObject';
import { commitCaptureProposals } from '../commit';

const TODAY = '2026-11-26';

type GoldenDump = {
  label: string;
  text: string;
  acts: number;
};

const GOLDEN_DUMPS: GoldenDump[] = [
  { label: 'single timed call', text: 'Call Ben tomorrow at 2pm.', acts: 1 },
  { label: 'single invoice shorthand', text: 'Invoice James.', acts: 1 },
  { label: 'single call shorthand', text: 'Call Sarah.', acts: 1 },
  { label: 'place and day shorthand', text: 'Mellons Bay tomorrow.', acts: 1 },
  { label: 'place and weekday shorthand', text: 'Riverside Apartments Friday morning.', acts: 1 },
  { label: 'verb plus person and time', text: 'Text Jordan 10am.', acts: 1 },
  { label: 'short site collection', text: 'Pick up keys from Hobson Street after lunch.', acts: 1 },
  { label: 'short repair and place', text: 'Replace the mixer tap at Harbour View.', acts: 1 },
  { label: 'all-day tools commitment', text: "I'm on the tools all day today at Mellons Bay job.", acts: 1 },
  { label: 'on-site morning block', text: 'On site at Harbour View all morning.', acts: 1 },
  { label: 'tomorrow site block', text: "I'm working at Riverside Apartments job all day tomorrow.", acts: 1 },
  { label: 'flat-out operational day', text: "I'm flat out at the depot today.", acts: 1 },
  { label: 'tools without duration', text: "I'm on the tools today at Mellons Bay job.", acts: 1 },
  { label: 'three comma-separated actions', text: 'Call Ben, email Sarah, invoice James.', acts: 3 },
  { label: 'three coordinated actions', text: 'Call Ben and email Sarah and invoice James.', acts: 3 },
  { label: 'mixed clock times', text: 'Measure the kitchen at 10am, then email Sarah at 2pm.', acts: 2 },
  { label: 'before travel sequence', text: 'Call Jordan before heading to Mellons Bay.', acts: 2 },
  { label: 'after travel sequence', text: 'Email Sarah after driving to Harbour View.', acts: 2 },
  { label: 'then travel and inspection', text: 'Call Ben, then drive to Mellons Bay, then inspect the deck.', acts: 3 },
  { label: 'three mixed temporal acts', text: 'Call Ben Friday actually Thursday, then email Sarah tomorrow at 9am, and invoice James by Monday.', acts: 3 },
  { label: 'spoken fillers and correction', text: 'Um send the quote Friday… actually Thursday, then uh order fittings Tuesday afternoon.', acts: 2 },
  { label: 'two explicit clocked acts', text: 'Book the plumber at 3pm; collect the keys at 4pm.', acts: 2 },
  { label: 'site travel and timed call', text: 'Head to the office first before heading to site tomorrow morning; call the supplier at 11am.', acts: 3 },
  { label: 'three site-linked actions', text: 'At Riverside Apartments job, call Sarah this morning. Pick up keys from Hobson Street after lunch. Email James this evening.', acts: 3 },
  { label: 'mixed all-day anchor and call', text: "I'm on site all day tomorrow at Harbour View job. Call James today at 2pm.", acts: 2 },
  { label: 'situational frame plus comma action', text: "I'm on the tools all day today at Mellons Bay job, then call James at 2pm.", acts: 2 },
  { label: 'situational frame plus coordinated action', text: "I'm on site all morning at Harbour View and call Sarah at 10am.", acts: 2 },
  { label: 'four-stage travel day', text: 'Call Ben, then drive to Mellons Bay, then inspect the deck, then email the client.', acts: 4 },
  { label: 'work, order and client follow-up', text: 'Write up the deck quote 30 minutes. Order screws and washers for the job. Text the client at 4pm.', acts: 3 },
  { label: 'three deadline acts', text: 'Follow up with the engineer Friday; book the inspection Monday; send the report Tuesday.', acts: 3 },
  { label: 'context plus two actions', text: 'Tomorrow at Mellons Bay. Invoice James. Call Sarah at 1pm.', acts: 3 },
  { label: 'noise between real actions', text: 'Hmm. Call Ben at 10am. Later. Email Sarah at noon.', acts: 2 },
  { label: 'observation then concrete order', text: "The supplier hasn't delivered yet, so order a replacement. Call Ben.", acts: 2 },
  { label: 'dependency and appointment sequence', text: 'Check the quote after lunch, then meet the client at 3pm.', acts: 2 },
  { label: 'speculative sibling beside action', text: 'Maybe email Sam later, but invoice James today.', acts: 1 },
  { label: 'negation and already-done beside action', text: "Call Ben tomorrow. Don't call Sarah. I already emailed James.", acts: 1 },
  { label: 'correction with person and place', text: 'Meet Hobsen Street tomorrow… actually Hobson Street, then call Jordan at 2pm.', acts: 2 },
];

function run(text: string) {
  return interpretCapture({ text, source: 'text', todayIso: TODAY, lexicon: ['Hobson Street', 'Mellons Bay', 'Riverside Apartments', 'Harbour View'] });
}

function reviewable(result: ReturnType<typeof run>) {
  return result.proposals.filter((proposal) => !proposal.blocked && proposal.selected !== false);
}

describe('Capture intelligence core C2 — golden dump corpus', () => {
  it('contains at least 25 substantive real-language day dumps', () => {
    expect(GOLDEN_DUMPS.length).toBeGreaterThanOrEqual(25);
  });

  it.each(GOLDEN_DUMPS)('$label → at least $acts reviewable act(s)', ({ text, acts }) => {
    const result = run(text);
    const ready = reviewable(result);
    expect(ready.length).toBeGreaterThanOrEqual(acts);
    expect(result.outcome).not.toBe('none');
    expect(result.outcome).not.toBe('clarify');

    const resolved = resolveCaptureProposals({
      rawText: text,
      proposals: result.proposals,
      context: {
        tasks: [],
        jobs: [
          { id: 'job-mellons', name: 'Mellons Bay', aliases: ['Mellons'] },
          { id: 'job-riverside', name: 'Riverside Apartments', aliases: ['Riverside'] },
          { id: 'job-harbour', name: 'Harbour View', aliases: ['Harbour'] },
        ],
        places: [
          { id: 'place-mellons', name: 'Mellons Bay', keywords: ['Mellons'] },
          { id: 'place-riverside', name: 'Riverside Apartments', keywords: ['Riverside'] },
          { id: 'place-harbour', name: 'Harbour View', keywords: ['Harbour'] },
          { id: 'place-hobson', name: 'Hobson Street', keywords: ['Hobson'] },
        ],
      },
    });
    if (/\b(?:today|tomorrow|(?:next\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))\b/i.test(text)) {
      expect(resolved.some((proposal) => proposal.surfaceDate || proposal.dueDate)).toBe(true);
    }
    if (/\b(?:\d{1,2}(?::\d{2})?\s*(?:am|pm)|\d{1,2}:\d{2})\b/i.test(text)) {
      expect(resolved.some((proposal) => proposal.intendedTime)).toBe(true);
    }
    if (/\b(?:Mellons Bay|Riverside Apartments|Harbour View|Hobson Street)\b/i.test(text)) {
      expect(resolved.some((proposal) => proposal.jobId || proposal.locationText)).toBe(true);
    }
    if (/\b(?:morning|afternoon|evening|after smoko|after lunch|before lunch)\b/i.test(text)) {
      expect(resolved.some((proposal) => proposal.intendedTime || (proposal.timeRole === 'event' && proposal.estimateMins))) .toBe(true);
    }
  });


  it('keeps a situational day anchor and its following action as separate reviewable proposals', () => {
    const comma = run("I'm on the tools all day today at Mellons Bay job, then call James at 2pm.");
    const anchors = comma.proposals.filter((proposal) => proposal.legacyFields?.situationalDayAnchor === true);
    const call = comma.proposals.find((proposal) => /Call James/i.test(proposal.summary));
    expect(anchors).toHaveLength(1);
    expect(anchors[0]).toMatchObject({ surfaceDate: TODAY, timeRole: 'event', estimateMins: 480 });
    expect(call).toMatchObject({ intendedTime: '14:00', blocked: false });
    expect(reviewable(comma)).toHaveLength(2);

    const coordinated = run("I'm on site all morning at Harbour View and call Sarah at 10am.");
    expect(coordinated.proposals.filter((proposal) => proposal.legacyFields?.situationalDayAnchor === true)).toHaveLength(1);
    expect(reviewable(coordinated)).toHaveLength(2);
  });

  it('keeps the three comma-separated actions as three distinct proposal source spans', () => {
    const result = run('Call Ben, email Sarah, invoice James.');
    expect(reviewable(result)).toHaveLength(3);
    expect(result.proposals.map((proposal) => proposal.sourceText?.trim())).toEqual([
      'Call Ben', 'email Sarah', 'invoice James',
    ]);
  });

  it('keeps before/after travel dependencies on their own second action spans', () => {
    const before = run('Call Jordan before heading to Mellons Bay.');
    const after = run('Email Sarah after driving to Harbour View.');
    expect(reviewable(before)).toHaveLength(2);
    expect(before.proposals[1].sourceText?.toLowerCase()).toContain('before heading');
    expect(reviewable(after)).toHaveLength(2);
    expect(after.proposals[1].sourceText?.toLowerCase()).toContain('after driving');
  });

  it('preserves independent time and date facets on adjacent acts', () => {
    const result = run('Call Ben Friday actually Thursday, then email Sarah tomorrow at 9am, and invoice James by Monday.');
    const ben = result.proposals.find((proposal) => /Ben/i.test(proposal.summary));
    const sarah = result.proposals.find((proposal) => /Sarah/i.test(proposal.summary));
    const james = result.proposals.find((proposal) => /James/i.test(proposal.summary));
    expect(ben?.dueDate).toBe('2026-11-26');
    expect(sarah).toMatchObject({ dueDate: '2026-11-27', intendedTime: '09:00' });
    expect(james?.dueDate).toBe('2026-11-30');
  });

  it('links a situational day anchor to its known job and place without blocking it', () => {
    const text = "I'm on the tools all day today at Mellons Bay job.";
    const interpreted = run(text);
    const [resolved] = resolveCaptureProposals({
      rawText: text,
      proposals: interpreted.proposals.filter((proposal) => proposal.legacyFields?.situationalDayAnchor === true),
      context: {
        tasks: [],
        jobs: [{ id: 'job-mellons', name: 'Mellons Bay', aliases: ['Mellons'] }],
        places: [{ id: 'place-mellons', name: 'Mellons Bay', keywords: ['Mellons'] }],
      },
    });
    expect(resolved).toMatchObject({ jobId: 'job-mellons', locationText: 'Mellons Bay', blocked: false });
  });

  it('retains two all-day job anchors with independent dates', () => {
    const result = run("I'm on the tools all day today at Mellons Bay job. I'm on site all day tomorrow at Riverside Apartments job.");
    const anchors = result.proposals.filter((proposal) => proposal.legacyFields?.situationalDayAnchor === true);
    expect(anchors).toHaveLength(2);
    expect(anchors.map((proposal) => proposal.surfaceDate)).toEqual([TODAY, '2026-11-27']);
  });

  it('keeps pure noise controls empty', () => {
    for (const text of ['hmm', 'later', 'um uh', 'stuff later', 'maybe later']) {
      const result = run(text);
      expect(result.proposals).toHaveLength(0);
    }
  });

  it('sends committed clocked, day-anchor, job/place and true unknown work to their correct Today homes', async () => {
    const interpreted = run("I'm on the tools all day today at Mellons Bay job. Call Jordan today at 2pm. Prepare site materials at Mellons Bay job. Sort the paperwork.");
    const resolved = resolveCaptureProposals({
      rawText: interpreted.rawText,
      proposals: interpreted.proposals,
      context: {
        tasks: [],
        jobs: [{ id: 'job-mellons', name: 'Mellons Bay' }],
        places: [{ id: 'place-mellons', name: 'Mellons Bay' }],
      },
    });
    const reviewed = resolved.map((proposal) => ({ ...proposal, selected: true, status: 'pending' as const }));
    const writes: Array<Record<string, unknown>> = [];
    const committed = await commitCaptureProposals({
      rawText: interpreted.rawText,
      proposals: reviewed,
      write: async (overrides) => { writes.push(overrides as unknown as Record<string, unknown>); return 'task-' + writes.length; },
    });
    expect(committed.completed).toBe(true);
    const rows = writes.map((saved, index) => ({
      task: {
        id: 'task-' + index,
        text: saved.text as string,
        intended_time: saved.intendedTime as string | null,
        surface_date: saved.surfaceDate as string | null,
        job_id: saved.jobId as string | null,
        location_text: saved.locationText as string | null,
        time_role: saved.timeRole as string | null,
        estimate_mins: saved.estimateMins as number | undefined,
      },
      remainingForThis: Number(saved.estimateMins ?? 0),
    }));
    const dayAnchors = rows.filter(isDayAnchorWorkRow);
    const segments = deriveDayObjectSegments(rows.filter((row) => !isDayAnchorWorkRow(row)), [], 0, undefined, TODAY);
    expect(dayAnchors).toHaveLength(1);
    expect(segments.find((segment) => segment.id === 'midday')?.rows.map((row) => row.task.text)).toContain('Call Jordan');
    expect(segments.find((segment) => segment.id === 'flexible')?.rows.some((row) => row.task.text?.includes('Prepare site materials'))).toBe(true);
    expect(segments.find((segment) => segment.id === 'unplaced')?.rows.some((row) => row.task.text?.includes('Sort the paperwork'))).toBe(true);
    expect(segments.find((segment) => segment.id === 'unplaced')?.rows.some((row) => row.task.text?.includes('Prepare site materials'))).toBe(false);
  });
});
