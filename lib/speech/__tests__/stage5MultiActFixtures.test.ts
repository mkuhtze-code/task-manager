import { describe, expect, it } from 'vitest';
import { processCaptureSpeech } from '../captureAdapter';

const TODAY = '2026-10-25';

describe('Stage 5 multi-act acceptance fixtures', () => {
  it('splits the Riverside day dump into exactly three proposals', () => {
    const result = processCaptureSpeech({
      todayIso: TODAY,
      text: 'Draft the site induction checklist for Riverside Block B about 25 minutes. Email the engineer the revised pour sequence. Buy cable ties and a pack of markers before Friday.',
    });
    expect(result.outcome).toBe('CREATE_MULTIPLE_TASKS');
    expect(result.proposals).toHaveLength(3);
    expect(result.proposals.map((proposal) => proposal.actionVerb)).toEqual(['draft', 'email', 'buy']);
  });

  it('splits the Lakeside / Harbour View / spare keys dump into exactly three proposals', () => {
    const result = processCaptureSpeech({
      todayIso: TODAY,
      text: "Meet the tiler at Lakeside Warehouse at 7:30 tomorrow for a measure-up. Book a table for 6:30 Thursday at Harbour View Bistro. Drop the spare keys at Mum's place on the way home.",
    });
    expect(result.outcome).toBe('CREATE_MULTIPLE_TASKS');
    expect(result.proposals).toHaveLength(3);
    expect(result.proposals.map((proposal) => proposal.actionVerb)).toEqual(['meet', 'book', 'drop']);
  });

  it('splits the variation / invoice / skip bin / SWMS dump into exactly four proposals', () => {
    const result = processCaptureSpeech({
      todayIso: TODAY,
      text: 'Write the variation claim for job 448 about 40 minutes. Chase invoice 8891 from the plasterer. Schedule a skip bin for Monday morning. Print two copies of the SWMS for the site hut.',
    });
    expect(result.outcome).toBe('CREATE_MULTIPLE_TASKS');
    expect(result.proposals).toHaveLength(4);
    expect(result.proposals.map((proposal) => proposal.actionVerb)).toEqual(['write', 'chase', 'schedule', 'print']);
  });
});
