import { describe, expect, it } from 'vitest';
import { processCaptureSpeech, captureMustNotCreate } from '../captureAdapter';
import { expandSpokenNumbers, stripFillers } from '../normalise';
import { extractActionClauses } from '../multiClause';

describe('Phase 14 — general speech/capture safety regressions', () => {
  it.each([
    'Maybe I should email the client tomorrow.',
    "I'm wondering whether I should call the supplier.",
    'Perhaps I should check the measurements next week.',
    'Hmm, maybe chase them when I have time.',
  ])('does not turn speculation into a task: %s', (text) => {
    const result = processCaptureSpeech({ text });
    console.info('[phase14-debug]', JSON.stringify({ text, clauses: extractActionClauses(text), acts: result.pipeline.interpretation?.semantic?.acts.map(({ kind, rawSpan, blocksTaskCreation, actionVerb }) => ({ kind, rawSpan, blocksTaskCreation, actionVerb })), decisions: result.decision?.actDecisions.map(({ action, reason, blocked, proposedSummary }) => ({ action, reason, blocked, proposedSummary })), outcome: result.outcome, mustNotCreateTask: result.mustNotCreateTask, proposals: result.proposals.map(({ summary, actionVerb }) => ({ summary, actionVerb })) }));
    expect(captureMustNotCreate(result)).toBe(true);
    expect(result.wouldMutateWithoutConfirm).toBe(false);
  });

  it('blocks a speculative sibling while preserving a separate explicit commitment', () => {
    const result = processCaptureSpeech({
      text: 'Maybe I should email the client tomorrow, but I need to call Ben today.',
    });
    console.info('[phase14-mixed-debug]', JSON.stringify({ clauses: extractActionClauses('Maybe I should email the client tomorrow, but I need to call Ben today.'), acts: result.pipeline.interpretation?.semantic?.acts.map(({ kind, rawSpan, blocksTaskCreation, actionVerb }) => ({ kind, rawSpan, blocksTaskCreation, actionVerb })), decisions: result.decision?.actDecisions.map(({ action, reason, blocked, proposedSummary }) => ({ action, reason, blocked, proposedSummary })), outcome: result.outcome, mustNotCreateTask: result.mustNotCreateTask, proposals: result.proposals.map(({ summary, actionVerb }) => ({ summary, actionVerb })) }));
    expect(result.outcome).toBe('CREATE_TASK');
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0].summary.toLowerCase()).toContain('ben');
    expect(result.proposals[0].summary.toLowerCase()).not.toContain('client');
    expect(result.mustNotCreateTask).toBe(false);
  });

  it.each([
    'Call the supplier tomorrow.',
    'I need to email the client tomorrow.',
    'Check the measurements next week.',
  ])('still recognises a direct action: %s', (text) => {
    const result = processCaptureSpeech({ text });
    expect(result.outcome).not.toBe('DO_NOT_CREATE');
    expect(result.wouldMutateWithoutConfirm).toBe(false);
  });

  it('preserves meaningful “like” after a subject pronoun', () => {
    expect(stripFillers('I like the current plan').text.toLowerCase()).toContain('like');
  });

  it('normalises spoken clock phrases before generic number expansion', () => {
    expect(expandSpokenNumbers('Meet the installer at three thirty').text).toMatch(/3:30/);
  });
});
