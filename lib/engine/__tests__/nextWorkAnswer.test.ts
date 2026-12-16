import { describe, expect, it } from 'vitest';
import { processInteraction } from '../interaction';

const baseContext = {
  interface: 'capture' as const,
  jobs: [],
  meetings: [],
  remainingMinsToday: 180 as number | null,
  openTaskCount: 2,
  todayDate: '2026-10-05',
};

function ask(text: string, nextWork: {
  title: string;
  windowLabel?: string | null;
  why?: string[];
  unknownEstimate?: boolean;
  unknownTravel?: boolean;
} | null) {
  return processInteraction({
    userId: 'u1',
    dryRun: true,
    input: { type: 'text', text },
    context: { ...baseContext, nextWork },
  });
}

describe('“What next” answer uses the shared deterministic order', () => {
  it('answers with the supplied next task and its real window and evidence', () => {
    const result = ask('What should I do next?', {
      title: 'Quote Henderson',
      windowLabel: '09:00–09:30',
      why: ['Stored estimate 30m', 'Fits in the day'],
      unknownEstimate: false,
      unknownTravel: false,
    });

    expect(result.outcome).toBe('ANSWER');
    expect(result.answer?.text).toBe('Next: Quote Henderson · 09:00–09:30 · Stored estimate 30m · Fits in the day');
    expect(result.answer?.evidence).toContain('next_work_question');
    expect(result.answer?.evidence).toContain('next_task=Quote Henderson');
    expect(result.answer?.evidence).toContain('next_window=09:00–09:30');
    expect(result.answer?.text).not.toContain('15 minutes');
  });

  it('says the ranked work is unavailable instead of guessing a duration', () => {
    const result = ask("What's next?", null);

    expect(result.outcome).toBe('ANSWER');
    expect(result.answer?.evidence).toContain('next_work_unavailable');
    expect(result.answer?.text).toContain("I do not have today's ranked work here");
    expect(result.answer?.text).not.toMatch(/15\s*min/i);
  });

  it('carries unknown estimate and travel flags without printing a number', () => {
    const result = ask('What next?', {
      title: 'Site visit',
      windowLabel: 'Travel unknown',
      why: ['Estimate unknown', 'Travel unknown'],
      unknownEstimate: true,
      unknownTravel: true,
    });

    expect(result.answer?.text).toContain('Travel unknown');
    expect(result.answer?.evidence).toContain('next_estimate_unknown');
    expect(result.answer?.evidence).toContain('next_travel_unknown');
    expect(result.answer?.text).not.toMatch(/\d{1,2}:\d{2}/);
  });
});
