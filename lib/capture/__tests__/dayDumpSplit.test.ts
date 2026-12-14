import { describe, expect, it } from 'vitest';
import { interpretCapture } from '../interpret';
import { resolveCaptureProposals } from '../resolve';

const TODAY = '2026-12-14';

const RAMBLING_DUMP = `Right so the day is a mess. I need to call Ben about the warranty on the Riverside job, then email Sarah the revised quote for Henderson 2451. Also I have to pick up the flashing from Bunnings before smoko. The Mellons Bay client wants the invoice by Friday. And I still need to book the scaffold inspection. Oh and remind me to order the cable ties and markers for the Hobson Street job.`;

describe('day dump splitting', () => {
  it('splits a long rambling dump into the separate items he said', () => {
    const result = interpretCapture({ text: RAMBLING_DUMP, source: 'text', todayIso: TODAY });
    const ready = result.proposals.filter((proposal) => !proposal.blocked);
    const summaries = ready.map((proposal) => proposal.summary.toLocaleLowerCase());

    expect(ready.length).toBeGreaterThanOrEqual(5);
    expect(summaries.some((summary) => summary.includes('ben'))).toBe(true);
    expect(summaries.some((summary) => summary.includes('sarah'))).toBe(true);
    expect(summaries.some((summary) => summary.includes('flashing'))).toBe(true);
    expect(summaries.some((summary) => summary.includes('invoice'))).toBe(true);
    expect(summaries.some((summary) => summary.includes('scaffold'))).toBe(true);
  });

  it('does not make two cards for the same act', () => {
    const result = interpretCapture({ text: RAMBLING_DUMP, source: 'text', todayIso: TODAY });
    const keys = result.proposals
      .filter((proposal) => !proposal.blocked)
      .map((proposal) => proposal.summary.toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim());
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('files each item to the right job when two jobs share one sentence', () => {
    const text = 'Call Ben about the Riverside Apartments warranty and email Sarah the Henderson 2451 quote.';
    const result = interpretCapture({ text, source: 'text', todayIso: TODAY });
    const resolved = resolveCaptureProposals({
      rawText: text,
      proposals: result.proposals,
      context: {
        tasks: [],
        jobs: [
          { id: 'job-riverside', name: 'Riverside Apartments' },
          { id: 'job-henderson', name: 'Henderson 2451' },
        ],
        places: [],
      },
    });

    const ben = resolved.find((proposal) => /ben/i.test(proposal.summary));
    const sarah = resolved.find((proposal) => /sarah/i.test(proposal.summary));

    expect(ben?.jobId).toBe('job-riverside');
    expect(sarah?.jobId).toBe('job-henderson');
  });

  it('keeps a job code inside the job name as a way to match the job', () => {
    const text = 'Email the quote for 2451 to Sarah';
    const result = interpretCapture({ text, source: 'text', todayIso: TODAY });
    const resolved = resolveCaptureProposals({
      rawText: text,
      proposals: result.proposals,
      context: {
        tasks: [],
        jobs: [{ id: 'job-henderson', name: 'Henderson 2451' }],
        places: [],
      },
    });

    expect(resolved[0]?.jobId).toBe('job-henderson');
  });

  it('keeps a client name as a way to match the job', () => {
    const text = 'Email Morgan the revised quote';
    const result = interpretCapture({ text, source: 'text', todayIso: TODAY });
    const resolved = resolveCaptureProposals({
      rawText: text,
      proposals: result.proposals,
      context: {
        tasks: [],
        jobs: [{ id: 'job-henderson', name: 'Henderson 2451', client: 'Morgan' }],
        places: [],
      },
    });

    expect(resolved[0]?.jobId).toBe('job-henderson');
  });

  it('leaves the job empty when two jobs share the same client', () => {
    const text = 'Email Morgan the revised quote';
    const result = interpretCapture({ text, source: 'text', todayIso: TODAY });
    const resolved = resolveCaptureProposals({
      rawText: text,
      proposals: result.proposals,
      context: {
        tasks: [],
        jobs: [
          { id: 'job-a', name: 'Henderson 2451', client: 'Morgan' },
          { id: 'job-b', name: 'Riverside Apartments', client: 'Morgan' },
        ],
        places: [],
      },
    });

    expect(resolved[0]?.jobId ?? null).toBeNull();
  });
});
