import { describe, expect, it } from 'vitest';
import { defaultPersonalCommunicationProfile } from '@/lib/communication/types';
import {
  applyVocabulary,
  emptyModel,
  learnAcceptedTokenCorrections,
  observeConfirmedInterpretation,
  recordSpeechCorrection,
} from '../learning';
import { interpretSpeech } from '../interpret';
import { applyLearnedLexicon, buildLearnedLexicon } from '@/lib/capture/learnedLexicon';

describe('speech learning', () => {
  it('explicit correction updates vocabulary with high weight', () => {
    const model = emptyModel('user-1');
    const profile = defaultPersonalCommunicationProfile('user-1');
    const { model: next, event } = recordSpeechCorrection(model, profile, {
      inputText: 'Call Chook tomorrow',
      originalInterpretation: 'Chook',
      correctedInterpretation: 'Chuck',
      kind: 'transcription_correction',
    });
    expect(event.confidence).toBe('high');
    expect(event.evidenceCount).toBeGreaterThanOrEqual(3);
    expect(next.vocabulary.some((v) => v.preferred === 'Chuck')).toBe(true);
  });

  it('applyVocabulary only after evidence threshold', () => {
    const model = emptyModel('user-1');
    model.vocabulary.push({
      spoken: 'Chook',
      preferred: 'Chuck',
      evidenceCount: 1,
      source: 'observation',
      lastEvidenceAt: new Date().toISOString(),
    });
    const weak = applyVocabulary('Call Chook tomorrow', model);
    expect(weak.applied.length).toBe(0);

    model.vocabulary[0].evidenceCount = 3;
    model.vocabulary[0].source = 'explicit_correction';
    const strong = applyVocabulary('Call Chook tomorrow', model);
    expect(strong.applied.length).toBe(1);
    expect(strong.text).toContain('Chuck');
  });

  it('learns an accepted review edit as explicit token evidence', () => {
    const model = emptyModel('user-1');
    const next = learnAcceptedTokenCorrections(model, [
      { source: 'hendreson', target: 'Henderson' },
    ]);
    expect(next).not.toBe(model);
    expect(next.vocabulary).toEqual([
      expect.objectContaining({
        spoken: 'hendreson',
        preferred: 'Henderson',
        source: 'explicit_correction',
        evidenceCount: 3,
      }),
    ]);
    expect(applyVocabulary('Call hendreson tomorrow', next).text).toContain('Henderson');
  });

  it('keeps one rule and adds evidence when the same acceptance repeats', () => {
    const model = emptyModel('user-1');
    const once = learnAcceptedTokenCorrections(model, [
      { source: 'hendreson', target: 'Henderson' },
    ]);
    const twice = learnAcceptedTokenCorrections(once, [
      { source: 'hendreson', target: 'Henderson' },
    ]);
    expect(twice.vocabulary).toHaveLength(1);
    expect(twice.vocabulary[0].evidenceCount).toBe(6);
  });

  it('does not let one contradicting acceptance rewrite an established rule', () => {
    const model = emptyModel('user-1');
    const established = learnAcceptedTokenCorrections(model, [
      { source: 'hendreson', target: 'Henderson' },
    ]);
    const once = learnAcceptedTokenCorrections(established, [
      { source: 'hendreson', target: 'Hendrix' },
    ]);
    expect(
      applyLearnedLexicon('Call hendreson tomorrow', buildLearnedLexicon({ model: once })).text
    ).toBe('Call Henderson tomorrow');
    expect(once.vocabulary).toEqual([
      expect.objectContaining({ preferred: 'Henderson', evidenceCount: 3 }),
      expect.objectContaining({ preferred: 'Hendrix', evidenceCount: 1 }),
    ]);

    // A second agreeing acceptance gives the new target more evidence, so it
    // wins. The system needs corroboration, not a single slip.
    const twice = learnAcceptedTokenCorrections(once, [
      { source: 'hendreson', target: 'Hendrix' },
    ]);
    expect(twice.vocabulary).toHaveLength(2);
    expect(twice.vocabulary[1]).toEqual(
      expect.objectContaining({ preferred: 'Hendrix', evidenceCount: 4 })
    );
    expect(
      applyLearnedLexicon('Call hendreson tomorrow', buildLearnedLexicon({ model: twice })).text
    ).toBe('Call Hendrix tomorrow');
  });

  it('ignores an empty acceptance set', () => {
    const model = emptyModel('user-1');
    expect(learnAcceptedTokenCorrections(model, [])).toBe(model);
  });

  it('confirmed interpretation observes certainty language', () => {
    const model = emptyModel('user-1');
    const interpretation = interpretSpeech("I'll probably get that done tomorrow.");
    const next = observeConfirmedInterpretation(model, interpretation);
    expect(next.userId).toBe('user-1');
  });
});
