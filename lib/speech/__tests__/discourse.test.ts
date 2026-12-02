/**
 * Discourse supersession + past-tense observation regressions (V5 resolve pass).
 */

import { describe, expect, it } from 'vitest';
import { processCaptureSpeech } from '../captureAdapter';
import { composeSemanticUtterance } from '../semantic/compose';
import { normaliseSpeech } from '../normalise';

function acts(text: string) {
  const n = normaliseSpeech(text);
  return composeSemanticUtterance(text, n);
}

describe('discourse — entity replacement', () => {
  it('Call Tim. Actually, call Tom. → only Tom survives as create candidate', () => {
    const u = acts('Call Tim. Actually, call Tom.');
    const createable = u.acts.filter(
      (a) => a.kind === 'action' && a.polarity !== 'negated' && !a.blocksTaskCreation
    );
    expect(createable.length).toBe(1);
    expect(createable[0].objectText?.toLowerCase()).toMatch(/tom/);
    const normalised = normaliseSpeech('Call Tim. Actually, call Tom.');
    expect(normalised.corrections.some((correction) =>
      /tim/i.test(correction.originalRaw) && /tom/i.test(correction.correctedRaw)
    )).toBe(true);
  });

  it('processCaptureSpeech does not dual-create Tim+Tom', () => {
    const r = processCaptureSpeech({ text: 'Call Tim. Actually, call Tom.' });
    expect(r.wouldMutateWithoutConfirm).toBe(false);
    const summaries = r.proposals.map((p) => p.summary.toLowerCase()).join(' ');
    if (r.proposals.length > 1) {
      const open = r.proposals.filter((p) => !p.blocked);
      expect(open.length).toBeLessThanOrEqual(1);
    }
    expect(summaries).toMatch(/tom/);
  });
});

describe('discourse — temporal revision', () => {
  it('Call Tim tomorrow. Actually Friday. → Friday attached, not dual create', () => {
    const u = acts('Call Tim tomorrow. Actually Friday.');
    const createable = u.acts.filter((a) => a.kind === 'action' && !a.blocksTaskCreation);
    expect(createable.length).toBeLessThanOrEqual(1);
    if (createable[0]) {
      const t = `${createable[0].temporalRaw ?? ''} ${createable[0].rawSpan}`.toLowerCase();
      expect(
        t.includes('friday') ||
          createable[0].evidence.some((e) => e.signal === 'temporal_revised')
      ).toBe(true);
    }
  });
});

describe('discourse — tell her attachment', () => {
  it('Email Sarah and tell her we are running late → single primary act preferred', () => {
    const r = processCaptureSpeech({
      text: 'Email Sarah and tell her we are running late.',
    });
    expect(r.wouldMutateWithoutConfirm).toBe(false);
    expect(['CREATE_TASK', 'ASK_CLARIFICATION', 'CREATE_MULTIPLE_TASKS']).toContain(r.outcome);
  });

  it('Call John about the job. Tell him I will be there Friday.', () => {
    const r = processCaptureSpeech({
      text: "Call John about the job. Tell him I'll be there Friday.",
    });
    expect(r.wouldMutateWithoutConfirm).toBe(false);
    expect(r.outcome).not.toBe('DO_NOT_CREATE');
  });
});

describe('discourse — past tense observation', () => {
  it('I called Tim. is not a create', () => {
    const r = processCaptureSpeech({ text: 'I called Tim.' });
    expect(r.wouldMutateWithoutConfirm).toBe(false);
    expect(['DO_NOT_CREATE', 'RECORD_OBSERVATION', 'NOTE_REPORTED', 'ASK_CLARIFICATION']).toContain(
      r.outcome
    );
  });
});

describe('discourse — mixed negation still works', () => {
  it('positive sibling survives', () => {
    const r = processCaptureSpeech({
      text: "I don't need to call Tim, but I do need to email Sarah.",
    });
    expect(r.wouldMutateWithoutConfirm).toBe(false);
    expect(r.mustNotCreateTask).toBe(false);
    expect(r.proposals.some((p) => /email|sarah/i.test(p.summary))).toBe(true);
  });
});

describe('discourse — wait no call', () => {
  it('wait wait no call Tom does not create', () => {
    const normalised = normaliseSpeech('wait wait no call Tom');
    expect(normalised.normalisedText).toMatch(/\bwait no call Tom\b/i);
    expect(normalised.corrections).toHaveLength(0);
    const r = processCaptureSpeech({ text: 'wait wait no call Tom' });
    expect(r.wouldMutateWithoutConfirm).toBe(false);
    expect(r.outcome).not.toBe('CREATE_TASK');
  });
});

describe('semantic composition — cross-domain action coverage', () => {
  it('composes coordinated research actions without losing either act', () => {
    const input = 'Compare the evidence for spaced repetition versus retrieval practice and save the strongest sources';
    const u = acts(input);
    const positive = u.acts.filter(
      (act) => act.kind === 'action' && act.polarity !== 'negated' && !act.blocksTaskCreation
    );
    expect(positive).toHaveLength(2);
    expect(positive.map((act) => act.actionVerb)).toEqual(['compare', 'save']);
    expect(positive[0].objectText?.toLowerCase()).toContain('spaced repetition');
    expect(positive[0].objectText?.toLowerCase()).toContain('retrieval practice');
    expect(positive[1].objectText?.toLowerCase()).toContain('strongest sources');

    const capture = processCaptureSpeech({ text: input });
    expect(capture.proposals.filter((proposal) => !proposal.blocked)).toHaveLength(2);
  });

  it('recognises verification phrased as “find out” and retains its dependency', () => {
    const u = acts('Find out whether the paper actually supports its conclusion before citing it');
    const action = u.acts.find((act) => act.kind === 'action');
    expect(action?.actionVerb).toBe('find out');
    expect(action?.objectText?.toLowerCase()).toContain('paper');
    expect(action?.dependency?.raw.toLowerCase()).toContain('before citing');
    expect(action?.blocksTaskCreation).toBe(false);

    const capture = processCaptureSpeech({
      text: 'Find out whether the paper actually supports its conclusion before citing it',
    });
    expect(capture.proposals.filter((proposal) => !proposal.blocked)).toHaveLength(1);
  });

  it('treats a quoted user-defined term as context, not a separate task', () => {
    const u = acts('I call the weekly review a “drift check”; add that phrase to my vocabulary');
    const definition = u.acts.find((act) =>
      act.evidence.some((item) => item.signal === 'definition_not_task')
    );
    expect(definition?.kind).toBe('observation');
    expect(definition?.blocksTaskCreation).toBe(true);
    const positive = u.acts.filter(
      (act) => act.kind === 'action' && act.polarity !== 'negated' && !act.blocksTaskCreation
    );
    expect(positive).toHaveLength(1);
    expect(positive[0].actionVerb).toBe('add');
  });

  it('recognises creative and vocabulary actions with unfamiliar objects', () => {
    const sketch = acts('Sketch three different cover concepts using a limited orange and blue palette');
    const add = acts('Add that phrase to my vocabulary');
    expect(sketch.acts.find((act) => act.kind === 'action')?.actionVerb).toBe('sketch');
    expect(sketch.acts.find((act) => act.kind === 'action')?.objectText?.toLowerCase()).toContain('cover concepts');
    expect(add.acts.find((act) => act.kind === 'action')?.actionVerb).toBe('add');
    expect(add.acts.find((act) => act.kind === 'action')?.objectText?.toLowerCase()).toContain('that phrase');
  });

  it('recognises spatial placement while preserving the rejected alternative', () => {
    const u = acts('Put the glimmerfold notes beside the atlas, not inside it');
    const action = u.acts.find((act) => act.kind === 'action');
    expect(action?.actionVerb).toBe('put');
    expect(action?.objectText?.toLowerCase()).toContain('glimmerfold notes');
    expect(action?.polarity).toBe('positive');
    expect(action?.objectText?.toLowerCase()).toContain('not inside it');
  });

  it('does not promote negated, speculative or informational controls', () => {
    const negated = acts('Do not compare the two proposals');
    const speculative = acts('Maybe sketch a cover concept sometime');
    const question = acts('What are the differences between a compiler and an interpreter?');
    expect(negated.acts.some((act) => act.kind === 'action' && act.blocksTaskCreation)).toBe(true);
    expect(speculative.acts.every((act) => act.kind !== 'action' || act.blocksTaskCreation)).toBe(true);
    expect(question.acts.every((act) => act.kind === 'question')).toBe(true);
  });
});
