import { describe, expect, it } from 'vitest';
import { interpretCapture } from '../interpret';
import { buildLearnedLexicon, describeLearnedLexicon } from '../learnedLexicon';
import {
  findLearnedTimePhrase,
  learnTimePhrase,
  removeTimePhrase,
} from '../learnedTimePhrases';
import { learnedRulesFromModel } from '@/lib/speech/learnedRuleSync';
import { emptyPersonalLanguageModel, type PersonalLanguageModel } from '@/lib/speech/types';
import { resolveCaptureProposals } from '../resolve';
import { jobAliasCandidate } from '../learnedAliases';

const TODAY = '2026-12-14';

function model(overrides: Partial<PersonalLanguageModel>): PersonalLanguageModel {
  return { ...emptyPersonalLanguageModel('test-user'), ...overrides };
}

describe('learning from his edits', () => {
  it('learns a time phrase and applies it to the next capture', () => {
    const entries = learnTimePhrase([], { phrase: 'after smoko', time: '10:30' });
    expect(findLearnedTimePhrase('Call Ben after smoko', entries)).toEqual({
      phrase: 'after smoko',
      time: '10:30',
    });

    const result = interpretCapture({
      text: 'Call Ben after smoko',
      source: 'text',
      todayIso: TODAY,
      learnedTimePhrases: entries,
    });
    expect(result.proposals[0]?.intendedTime).toBe('10:30');
  });

  it('replaces the time for the same words and can remove the rule', () => {
    const first = learnTimePhrase([], { phrase: 'first thing', time: '07:00' });
    const second = learnTimePhrase(first, { phrase: 'First thing', time: '06:45' });
    expect(second).toHaveLength(1);
    expect(second[0].time).toBe('06:45');
    expect(removeTimePhrase(second, 'first thing')).toEqual([]);
  });

  it('ignores a phrase with no real clock', () => {
    expect(learnTimePhrase([], { phrase: 'arvo', time: 'later' })).toEqual([]);
  });

  it('keeps the kind of a learned job or name correction', () => {
    const lexicon = buildLearnedLexicon({
      model: model({
        vocabulary: [{
          spoken: 'hendo',
          preferred: 'Henderson 2451',
          evidenceCount: 1,
          source: 'explicit_correction',
          kind: 'job',
          lastEvidenceAt: '2026-12-14T09:00:00.000Z',
        }],
        nameAliases: [{ spoken: 'big job', canonical: 'Riverside Apartments', evidenceCount: 1, kind: 'job' }],
      }),
    });

    expect(lexicon.rules.map((rule) => [rule.spoken, rule.kind])).toEqual([
      ['big job', 'job'],
      ['hendo', 'job'],
    ]);
    expect(describeLearnedLexicon(lexicon)[0]).toContain('job');
  });

  it('mirrors the kind to the account', () => {
    const rows = learnedRulesFromModel(model({
      nameAliases: [{ spoken: 'morg', canonical: 'Morgan', evidenceCount: 1, kind: 'name' }],
    }));
    expect(rows).toEqual([{
      source_token: 'morg',
      target_token: 'Morgan',
      origin: 'name_alias',
      evidence_count: 1,
      kind: 'name',
    }]);
  });

  it('uses a learned job alias so the next capture links the right job', () => {
    const text = 'Call about the big job tomorrow';
    const learned = interpretCapture({
      text,
      source: 'text',
      todayIso: TODAY,
      languageModel: model({
        nameAliases: [{ spoken: 'big job', canonical: 'Riverside Apartments', evidenceCount: 1, kind: 'job' }],
      }),
    });
    const [resolved] = resolveCaptureProposals({
      rawText: text,
      proposals: learned.proposals,
      context: {
        tasks: [],
        jobs: [{ id: 'job-riverside', name: 'Riverside Apartments' }],
        places: [],
      },
    });
    expect(resolved?.jobId).toBe('job-riverside');
  });

  it('learns a bare job nickname but not a word that describes something else', () => {
    // "Hendo" names the job, so the next capture can link it.
    expect(jobAliasCandidate({
      sourceText: 'Call about Hendo.',
      jobName: 'Henderson 2451',
    })).toBe('Hendo');
    // "Kilmore" describes the leak. It is a place, not a name for the job, so
    // linking the card must not teach it as a job nickname.
    expect(jobAliasCandidate({
      sourceText: 'Phone the plumber about the Kilmore leak.',
      jobName: 'Holloway extension',
    })).toBeNull();
  });

  it('learns a name correction so the next capture spells it right', () => {
    const learned = interpretCapture({
      text: 'Email morg the quote',
      source: 'text',
      todayIso: TODAY,
      languageModel: model({
        nameAliases: [{ spoken: 'morg', canonical: 'Morgan', evidenceCount: 1, kind: 'name' }],
      }),
    });
    expect(learned.proposals[0]?.summary).toMatch(/Morgan/);
  });
});
