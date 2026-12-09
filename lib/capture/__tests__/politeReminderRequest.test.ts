import { describe, expect, it } from 'vitest';
import { interpretCapture } from '@/lib/capture/interpret';
import { interpretSpeech } from '@/lib/speech/interpret';
import { isPoliteReminderRequest } from '@/lib/speech/semantic/requestFrames';

const todayIso = '2026-12-09';

function outcomeFor(text: string) {
  return interpretCapture({ text, todayIso });
}

describe('isPoliteReminderRequest', () => {
  it('recognises a polite reminder to do something', () => {
    expect(isPoliteReminderRequest('Can you remind me to call Ben tomorrow?')).toBe(true);
    expect(isPoliteReminderRequest('Could you remind me to email Sarah?')).toBe(true);
    expect(isPoliteReminderRequest('Could you please remind me to send the invoice?')).toBe(true);
    expect(isPoliteReminderRequest('Would you also remind me to order the scaffold?')).toBe(true);
  });

  it('leaves questions about the past alone', () => {
    expect(isPoliteReminderRequest('Can you remind me whether I called Ben?')).toBe(false);
    expect(isPoliteReminderRequest('Could you remind me if the scaffold was ordered?')).toBe(false);
    expect(isPoliteReminderRequest('Remind me whether I called Ben.')).toBe(false);
  });

  it('does not treat any other polite lead as a request', () => {
    expect(isPoliteReminderRequest('Can you call Ben tomorrow?')).toBe(false);
    expect(isPoliteReminderRequest('Could you check the quote?')).toBe(false);
  });
});

describe('polite reminder becomes a task proposal', () => {
  it('creates one proposal for "can you remind me to"', () => {
    const result = outcomeFor('Can you remind me to call Ben tomorrow?');
    expect(result.outcome).toBe('single');
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0].summary).toMatch(/call ben/i);
  });

  it('creates one proposal for "could you remind me to"', () => {
    const result = outcomeFor('Could you remind me to call Ben tomorrow?');
    expect(result.outcome).toBe('single');
    expect(result.proposals[0].summary).toMatch(/call ben/i);
  });

  it('creates one proposal when "please" sits in the frame', () => {
    const result = outcomeFor('Could you please remind me to call Ben tomorrow?');
    expect(result.outcome).toBe('single');
    expect(result.proposals[0].summary).toMatch(/call ben/i);
  });

  it('keeps the task meaning at the semantic layer', () => {
    const interpretation = interpretSpeech('Can you remind me to call Ben tomorrow?');
    expect(interpretation.mustNotCreateTask).toBe(false);
    expect(interpretation.semantic?.acts).toHaveLength(1);
    expect(interpretation.semantic?.acts[0].kind).toBe('action');
  });
});

describe('a question about the past stays a question', () => {
  it('does not create a proposal for "remind me whether"', () => {
    const result = outcomeFor('Can you remind me whether I called Ben?');
    expect(result.proposals).toHaveLength(0);
    expect(['clarify', 'none']).toContain(result.outcome);
  });

  it('does not create a proposal for the bare "remind me whether" form', () => {
    const result = outcomeFor('Remind me whether I called Ben.');
    expect(result.proposals).toHaveLength(0);
    expect(['clarify', 'none']).toContain(result.outcome);
  });

  it('does not create a proposal for "remind me if"', () => {
    const result = outcomeFor('Could you remind me if the scaffold was ordered?');
    expect(result.proposals).toHaveLength(0);
    expect(['clarify', 'none']).toContain(result.outcome);
  });
});

describe('a polite request in question form', () => {
  it('creates a task for "Can you call Ben tomorrow?"', () => {
    // Reviewed policy: a polite request in question form is an act.
    const result = outcomeFor('Can you call Ben tomorrow?');
    expect(result.proposals).toHaveLength(1);
    expect(result.outcome).toBe('single');
  });
});
