import { describe, expect, it } from 'vitest';
import { composeSemanticUtterance } from '../semantic/compose';
import type { SemanticUtterance } from '../semantic/types';
import { tryStructuralMultiItemCapture } from '@/lib/collections/structuralCapture';

/**
 * Paraphrases for the seven causes fixed before the held-out run. These are
 * not the corpus sentences: each rule must hold for a new surface form.
 */
function positiveActions(u: SemanticUtterance) {
  return u.acts.filter(
    (act) => act.kind === 'action' && act.polarity !== 'negated' && !act.blocksTaskCreation
  );
}

describe('spoken correction is a value swap, not a sentence pattern', () => {
  it('replaces a recipient after a dash', () => {
    const u = composeSemanticUtterance('Send the quote to Amara—sorry, I meant Anika.');
    expect(u.rawText).toContain('Anika');
    expect(u.rawText).not.toContain('Amara');
    expect(positiveActions(u)).toHaveLength(1);
  });

  it('replaces a destination and keeps the sibling prohibition', () => {
    const u = composeSemanticUtterance(
      "Put the notes in the shared folder—sorry, the private folder, and don't notify the group."
    );
    expect(u.rawText).toContain('private folder');
    expect(u.rawText).not.toContain('shared folder');
    expect(positiveActions(u).some((act) => /private folder/i.test(act.rawSpan))).toBe(true);
    expect(
      u.acts.some((act) => act.kind === 'action' && act.polarity === 'negated')
    ).toBe(true);
  });

  it('replaces a time value', () => {
    const u = composeSemanticUtterance('Meet Sam at 3—sorry, 4.');
    expect(u.rawText).toContain('at 4');
    expect(u.rawText).not.toMatch(/at 3/);
  });

  it('replaces a quoted title and does not ask for a referent', () => {
    const u = composeSemanticUtterance(
      "Change the title to 'Quarterly review'—actually, call it 'Q3 review' instead."
    );
    expect(u.rawText).toContain('Q3 review');
    expect(u.rawText).not.toContain('Quarterly');
    expect(u.reasons).not.toContain('ambiguous_reference');
  });

  it.each([
    'Change the title to “Quarterly review”—actually, call it “Q3 review” instead.',
    'Change the title to ‘Quarterly review’—actually, call it ‘Q3 review’ instead.',
  ])('merges a correction with curly quotes: %s', (raw) => {
    const u = composeSemanticUtterance(raw);
    expect(u.rawText).toContain('Q3 review');
    expect(u.rawText).not.toContain('Quarterly');
    expect(u.reasons).not.toContain('ambiguous_reference');
  });

  it('does not replace a whole action correction with a value', () => {
    const u = composeSemanticUtterance('Call Mark—actually, email Sarah instead.');
    expect(u.rawText).toContain('Call Mark');
    expect(u.rawText).toContain('email Sarah');
  });
});

describe('a polite request stays a request in other frames', () => {
  it.each([
    'Will you send the report tomorrow?',
    'Could you please check the invoice?',
  ])('treats %s as work', (raw) => {
    expect(positiveActions(composeSemanticUtterance(raw)).length).toBeGreaterThan(0);
  });

  it('keeps a request for a fact as a question', () => {
    const u = composeSemanticUtterance('Can you tell me when the meeting is?');
    expect(positiveActions(u)).toHaveLength(0);
  });
});

describe('reported requests are not the user commitment', () => {
  it.each([
    'The client asked me to send the quote today.',
    'My boss has asked me to call the supplier.',
  ])('blocks %s', (raw) => {
    const u = composeSemanticUtterance(raw);
    expect(positiveActions(u)).toHaveLength(0);
    expect(u.acts.some((act) => act.kind === 'reported_speech')).toBe(true);
  });

  it('keeps a first-person request as the user act', () => {
    const u = composeSemanticUtterance('I asked Ravi to send the quote.');
    expect(positiveActions(u).length).toBeGreaterThan(0);
  });
});

describe('a local demonstrative needs a matching antecedent', () => {
  it('resolves "that fact" to the preceding clause without asking', () => {
    const u = composeSemanticUtterance(
      "The referral has expired; note that fact, but don't request a replacement yet."
    );
    expect(u.reasons).not.toContain('ambiguous_reference');
    expect(positiveActions(u).some((act) => /note/i.test(act.rawSpan))).toBe(true);
  });

  it('resolves "that errand" to the previous object', () => {
    const u = composeSemanticUtterance(
      'I picked up the parcel already, so remove that errand from my list.'
    );
    expect(u.reasons).not.toContain('ambiguous_reference');
  });

  it('asks when the noun does not match the previous object', () => {
    const u = composeSemanticUtterance('Move the parcel, then update that invoice.');
    expect(u.reasons).toContain('ambiguous_reference');
  });

  it('does not read a pronoun inside a quote as the user referent', () => {
    const u = composeSemanticUtterance("Add the line 'send it Friday' to the brief.");
    expect(u.reasons).not.toContain('ambiguous_reference');
  });
});

describe('an exclusion phrase limits the act, it does not negate it', () => {
  it('keeps "find a time" as work when booking is excluded', () => {
    const u = composeSemanticUtterance(
      'Can you find a time next week when both teams are free, without booking anything?'
    );
    const find = positiveActions(u).find((act) => act.actionVerb === 'find');
    expect(find).toBeTruthy();
    expect(find?.polarity).not.toBe('negated');
  });
});

describe('a source phrase marks an errand, not a list', () => {
  it('does not read a purchase from a supplier as a list', () => {
    expect(
      tryStructuralMultiItemCapture(
        'Get three 90-degree elbows and one reducer, all in 50 mm, from the supplier.'
      )
    ).toBeNull();
  });

  it('still reads a plain item enumeration as a list', () => {
    expect(tryStructuralMultiItemCapture('Milk, eggs and bread.')).not.toBeNull();
  });
});
