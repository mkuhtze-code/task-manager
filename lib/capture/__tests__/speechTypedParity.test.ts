import { describe, expect, it } from 'vitest';
import { interpretCapture } from '@/lib/capture/interpret';

describe('typed and speech-origin Capture parity', () => {
  it.each([
    'Call Ben before lunch and then email Sarah Friday',
    'Pick up timber from Hobson Street after the site visit',
    'Book the supplier for tomorrow, then inspect the delivery on Friday',
  ])('produces the same canonical proposal shape for typed and speech-origin text: %s', (text) => {
    const typed = interpretCapture({ text, source: 'text', todayIso: '2026-11-26' });
    const spoken = interpretCapture({ text, source: 'speech_transcript', todayIso: '2026-11-26' });
    const proposalShape = (result: typeof typed) => ({
      outcome: result.outcome,
      proposals: result.proposals.map((proposal) => ({
        operation: proposal.operation,
        summary: proposal.summary,
        sourceText: proposal.sourceText,
        surfaceDate: proposal.surfaceDate,
        dueDate: proposal.dueDate,
        intendedTime: proposal.intendedTime,
        timeRole: proposal.timeRole,
        triggerCondition: proposal.triggerCondition,
        estimateMins: proposal.estimateMins,
        jobId: proposal.jobId,
        locationText: proposal.locationText,
        blocked: proposal.blocked,
        reason: proposal.reason,
      })),
    });
    expect(proposalShape(spoken)).toEqual(proposalShape(typed));
  });
});
