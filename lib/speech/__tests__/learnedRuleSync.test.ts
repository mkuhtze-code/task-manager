import { describe, expect, it } from 'vitest';
import {
  learnedRulesFromModel,
  reconcileLearnedRules,
} from '@/lib/speech/learnedRuleSync';
import { emptyPersonalLanguageModel, type PersonalLanguageModel } from '@/lib/speech/types';

function modelWithVocabulary(
  userId: string,
  vocabulary: Array<{ spoken: string; preferred: string; evidenceCount: number; source: 'explicit_correction' | 'repeated_usage' }>,
): PersonalLanguageModel {
  return {
    ...emptyPersonalLanguageModel(userId),
    vocabulary: vocabulary.map((entry) => ({
      ...entry,
      lastEvidenceAt: '2026-12-10T00:00:00.000Z',
    })),
  };
}

describe('speech learned-rule mirror', () => {
  it('mirrors the exact rules the device applies', () => {
    const model = modelWithVocabulary('u1', [
      { spoken: 'hobson', preferred: 'Hobson St', evidenceCount: 2, source: 'explicit_correction' },
    ]);
    expect(learnedRulesFromModel(model)).toEqual([
      {
        source_token: 'hobson',
        target_token: 'Hobson St',
        origin: 'explicit_correction',
        evidence_count: 2,
        kind: 'word',
      },
    ]);
  });

  it('marks a retargeted rule stale instead of keeping both targets', () => {
    const model = modelWithVocabulary('u1', [
      { spoken: 'hobson', preferred: 'Hobson St', evidenceCount: 2, source: 'explicit_correction' },
    ]);
    const { stale, current } = reconcileLearnedRules(
      [{ source_token: 'hobson', target_token: 'Hobson Road' }],
      model,
    );
    expect(stale).toEqual([{ source_token: 'hobson', target_token: 'Hobson Road' }]);
    expect(current.map((rule) => rule.target_token)).toEqual(['Hobson St']);
  });

  it('removes a rule the model no longer produces', () => {
    const { stale, current } = reconcileLearnedRules(
      [{ source_token: 'zelo', target_token: 'Zelo Builders' }],
      modelWithVocabulary('u1', []),
    );
    expect(current).toEqual([]);
    expect(stale).toEqual([{ source_token: 'zelo', target_token: 'Zelo Builders' }]);
  });

  it('is last-writer-wins per account until one shared model exists', () => {
    // Documented contract: two devices with different local models reconcile
    // the same account table. The later sync removes the other device's rule.
    const deviceA = modelWithVocabulary('u1', [
      { spoken: 'hobson', preferred: 'Hobson St', evidenceCount: 2, source: 'explicit_correction' },
    ]);
    const deviceB = modelWithVocabulary('u1', [
      { spoken: 'zelo', preferred: 'Zelo Builders', evidenceCount: 2, source: 'explicit_correction' },
    ]);
    const afterA = learnedRulesFromModel(deviceA);
    const second = reconcileLearnedRules(afterA, deviceB);
    expect(second.stale).toEqual([{ source_token: 'hobson', target_token: 'Hobson St' }]);
    expect(second.current.map((rule) => rule.source_token)).toEqual(['zelo']);
  });

  it('ignores accepted corrections, which the dictionary already owns', () => {
    const model: PersonalLanguageModel = {
      ...emptyPersonalLanguageModel('u1'),
      vocabulary: [],
      nameAliases: [{ spoken: 'river', canonical: 'Riverside', evidenceCount: 1 }],
    };
    const rules = learnedRulesFromModel(model);
    expect(rules).toEqual([
      {
        source_token: 'river',
        target_token: 'Riverside',
        origin: 'name_alias',
        evidence_count: 1,
        kind: 'name',
      },
    ]);
  });
});
