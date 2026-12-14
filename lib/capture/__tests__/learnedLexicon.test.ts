import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { interpretCapture } from '@/lib/capture/interpret';
import type { CaptureProposalItem } from '@/lib/capture/proposal';
import {
  applyLearnedLexicon,
  buildLearnedLexicon,
  describeLearnedLexicon,
} from '@/lib/capture/learnedLexicon';
import {
  emptyPersonalLanguageModel,
  type PersonalLanguageModel,
  type PersonalSpeechVocabularyEntry,
} from '@/lib/speech/types';
import { learnedRulesFromModel, reconcileLearnedRules } from '@/lib/speech/learnedRuleSync';

/**
 * Deterministic learning contract.
 *
 * The learner may only rewrite language from stored, gated evidence. These
 * tests pin the safety properties: whole tokens, one pass, one target per
 * spoken form, and identical output for identical evidence.
 */

const TODAY = '2026-10-09';

function modelWithVocabulary(entries: PersonalSpeechVocabularyEntry[]): PersonalLanguageModel {
  return {
    ...emptyPersonalLanguageModel('test-user'),
    vocabulary: entries,
  };
}

function vocabulary(
  spoken: string,
  preferred: string,
  evidenceCount: number,
  source: PersonalSpeechVocabularyEntry['source'] = 'explicit_correction',
): PersonalSpeechVocabularyEntry {
  return {
    spoken,
    preferred,
    evidenceCount,
    source,
    lastEvidenceAt: '2026-10-09T09:00:00.000Z',
  };
}

function project(interpretation: ReturnType<typeof interpretCapture>) {
  return {
    outcome: interpretation.outcome,
    message: interpretation.message,
    proposals: interpretation.proposals.map((proposal: CaptureProposalItem) => ({
      summary: proposal.summary,
      sourceText: proposal.sourceText ?? null,
      blocked: proposal.blocked,
      operation: proposal.operation,
      dueDate: proposal.dueDate ?? null,
      surfaceDate: proposal.surfaceDate ?? null,
      locationText: proposal.locationText ?? null,
    })),
  };
}

describe('learned lexicon: evidence gates', () => {
  it('applies an explicit correction and reports its origin', () => {
    const lexicon = buildLearnedLexicon({
      model: modelWithVocabulary([vocabulary('hendo', 'Henderson', 2)]),
    });

    const result = applyLearnedLexicon('Call Hendo about the van.', lexicon);

    expect(result.text).toBe('Call Henderson about the van.');
    expect(result.applied).toEqual([
      { spoken: 'hendo', preferred: 'Henderson', origin: 'explicit_correction' },
    ]);
  });

  it('ignores one or two ordinary observations', () => {
    const lexicon = buildLearnedLexicon({
      model: modelWithVocabulary([vocabulary('sanga', 'sandwich', 2, 'observation')]),
    });

    expect(lexicon.rules).toEqual([]);
    expect(lexicon.rejected.map((item) => item.reason)).toContain('insufficient_evidence');
    expect(applyLearnedLexicon('Grab a sanga.', lexicon).text).toBe('Grab a sanga.');
  });

  it('applies repeated usage once it reaches three observations', () => {
    const lexicon = buildLearnedLexicon({
      model: modelWithVocabulary([vocabulary('sanga', 'sandwich', 3, 'observation')]),
    });

    expect(applyLearnedLexicon('Grab a sanga.', lexicon).text).toBe('Grab a sandwich.');
  });

  it('accepts a durable correction promoted from review', () => {
    const lexicon = buildLearnedLexicon({
      acceptedCorrections: [{ source_token: 'hendo', target_token: 'Henderson' }],
    });

    expect(applyLearnedLexicon('Email hendo.', lexicon).text).toBe('Email Henderson.');
  });
});

describe('learned lexicon: conflict and shape rules', () => {
  it('drops equal-evidence targets instead of guessing', () => {
    const lexicon = buildLearnedLexicon({
      model: modelWithVocabulary([
        vocabulary('davo', 'Davidson', 3),
        vocabulary('davo', 'Davison', 3),
      ]),
    });

    expect(lexicon.rules).toEqual([]);
    expect(lexicon.rejected.every((item) => item.reason === 'conflict')).toBe(true);
    expect(applyLearnedLexicon('Ask davo.', lexicon).text).toBe('Ask davo.');
  });

  it('keeps the target with more evidence', () => {
    const lexicon = buildLearnedLexicon({
      model: modelWithVocabulary([
        vocabulary('davo', 'Davison', 3),
        vocabulary('davo', 'Davidson', 5),
      ]),
    });

    expect(applyLearnedLexicon('Ask davo.', lexicon).text).toBe('Ask Davidson.');
  });

  it('rejects a rule that would rewrite part of a longer word', () => {
    const lexicon = buildLearnedLexicon({
      model: modelWithVocabulary([vocabulary('hend', 'Henderson', 3)]),
    });

    expect(applyLearnedLexicon('The hendersonville job is done.', lexicon).text)
      .toBe('The hendersonville job is done.');
  });

  it('prefers the longest learned phrase at the same position', () => {
    const lexicon = buildLearnedLexicon({
      model: modelWithVocabulary([
        vocabulary('hobson', 'Hobson', 3),
        vocabulary('hobson st', 'Hobson Street', 3),
      ]),
    });

    expect(applyLearnedLexicon('Meet at hobson st today.', lexicon).text)
      .toBe('Meet at Hobson Street today.');
  });

  it('cannot chain one learned rule into another', () => {
    const lexicon = buildLearnedLexicon({
      model: modelWithVocabulary([
        vocabulary('alpha', 'bravo', 3),
        vocabulary('bravo', 'charlie', 3),
      ]),
    });

    expect(applyLearnedLexicon('alpha bravo', lexicon).text).toBe('bravo charlie');
  });

  it('rejects a rule that does not change the word', () => {
    const lexicon = buildLearnedLexicon({
      model: modelWithVocabulary([vocabulary('hobson', 'Hobson', 3)]),
    });

    expect(lexicon.rules).toEqual([]);
    expect(lexicon.rejected[0]?.reason).toBe('identity');
  });

  it('mirrors exactly the rules the device applies to the account', () => {
    const model: PersonalLanguageModel = {
      ...emptyPersonalLanguageModel('test-user'),
      vocabulary: [
        vocabulary('hendo', 'Henderson', 2),
        vocabulary('sanga', 'sandwich', 2, 'observation'),
        vocabulary('davo', 'Davidson', 3),
        vocabulary('davo', 'Davison', 3),
      ],
      nameAliases: [
        { spoken: 'big job', canonical: 'Riverside Apartments', evidenceCount: 1 },
      ],
    };

    const rows = learnedRulesFromModel(model);

    expect(rows.map((row) => row.source_token).sort()).toEqual(['big job', 'hendo']);
    expect(rows.find((row) => row.source_token === 'hendo')).toEqual({
      source_token: 'hendo',
      target_token: 'Henderson',
      origin: 'explicit_correction',
      evidence_count: 2,
      kind: 'word',
    });
  });

  it('reconciles stored rows with the rules the model currently applies', () => {
    const model = modelWithVocabulary([vocabulary('hendo', 'Henderson', 3)]);
    const stored = learnedRulesFromModel(model);

    const unchanged = reconcileLearnedRules(stored, model);
    expect(unchanged.stale).toEqual([]);
    expect(unchanged.current).toEqual(stored);

    const pairs = stored.map(({ source_token, target_token }) => ({ source_token, target_token }));
    const removed = reconcileLearnedRules(stored, modelWithVocabulary([]));
    expect(removed.stale).toEqual(pairs);
    expect(removed.current).toEqual([]);

    const retargeted = reconcileLearnedRules(
      stored,
      modelWithVocabulary([vocabulary('hendo', 'Hendrix', 3)]),
    );
    expect(retargeted.stale).toEqual(pairs);
    expect(retargeted.current.map((row) => row.target_token)).toEqual(['Hendrix']);

    const weakened = reconcileLearnedRules(
      stored,
      modelWithVocabulary([vocabulary('hendo', 'Henderson', 2, 'observation')]),
    );
    expect(weakened.stale).toEqual(pairs);
    expect(weakened.current).toEqual([]);
  });

  it('builds the same rules from the same evidence in any order', () => {
    const entries = [
      vocabulary('davo', 'Davidson', 5),
      vocabulary('hobson st', 'Hobson Street', 3),
      vocabulary('hendo', 'Henderson', 2),
    ];

    const forward = buildLearnedLexicon({ model: modelWithVocabulary(entries) });
    const reverse = buildLearnedLexicon({ model: modelWithVocabulary([...entries].reverse()) });

    expect(JSON.stringify(reverse)).toBe(JSON.stringify(forward));
    expect(describeLearnedLexicon(reverse)).toEqual(describeLearnedLexicon(forward));
  });
});

describe('learned lexicon: capture integration', () => {
  it('makes a typed capture equal to the user having written the corrected word', () => {
    const utterance = 'Call hendo about the van tomorrow.';
    const corrected = 'Call Henderson about the van tomorrow.';
    const acceptedCorrections = [{ source_token: 'hendo', target_token: 'Henderson' }];

    const before = interpretCapture({ text: utterance, source: 'text', todayIso: TODAY });
    const learned = interpretCapture({
      text: utterance,
      source: 'text',
      todayIso: TODAY,
      acceptedCorrections,
    });
    const written = interpretCapture({ text: corrected, source: 'text', todayIso: TODAY });

    expect(project(learned)).toEqual(project(written));
    expect(project(learned)).not.toEqual(project(before));
  });

  it('reports the learned rewrite in the interpretation trace', () => {
    let trace: Parameters<NonNullable<Parameters<typeof interpretCapture>[0]['trace']>>[0] | null = null;

    interpretCapture({
      text: 'Call hendo about the van.',
      source: 'text',
      todayIso: TODAY,
      acceptedCorrections: [{ source_token: 'hendo', target_token: 'Henderson' }],
      trace: (value) => {
        trace = value;
      },
    });

    expect(trace?.learnedLexicon).toEqual([
      { spoken: 'hendo', preferred: 'Henderson', origin: 'accepted_correction' },
    ]);
  });

  it('gives typed and speech paths the same learned result', () => {
    const model = modelWithVocabulary([vocabulary('hendo', 'Henderson', 3)]);
    const input = {
      text: 'Email hendo the quote and call hobson st.',
      todayIso: TODAY,
      languageModel: model,
    };

    expect(project(interpretCapture({ ...input, source: 'text' })))
      .toEqual(project(interpretCapture({ ...input, source: 'speech_transcript' })));
  });
});

describe('deterministic replay', () => {
  function developmentRecords(): Array<{ id: string; utterance: string }> {
    const directory = join(process.cwd(), 'data/intelligence-corpus/examples');
    const files = readdirSync(directory).filter((file) => file.endsWith('.jsonl')).sort();
    return files.flatMap((file) =>
      readFileSync(join(directory, file), 'utf8')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith('#'))
        .map((line) => JSON.parse(line) as { id: string; utterance: string; split: string })
        .filter((record) => record.split === 'development'),
    );
  }

  it('returns the same result for the same input on every run', () => {
    const records = developmentRecords();
    expect(records.length).toBeGreaterThan(0);

    for (const record of records) {
      const first = interpretCapture({ text: record.utterance, source: 'text', todayIso: TODAY });
      const second = interpretCapture({ text: record.utterance, source: 'text', todayIso: TODAY });
      expect(project(second), record.id).toEqual(project(first));
    }
  });

  it('returns the same result when the learned lexicon is rebuilt', () => {
    const model = modelWithVocabulary([
      vocabulary('hendo', 'Henderson', 3),
      vocabulary('hobson st', 'Hobson Street', 3),
    ]);
    const text = 'Email hendo and meet at hobson st tomorrow.';

    const first = interpretCapture({ text, source: 'text', todayIso: TODAY, languageModel: model });
    const rebuilt = buildLearnedLexicon({ model });
    const second = interpretCapture({
      text: applyLearnedLexicon(text, rebuilt).text,
      source: 'text',
      todayIso: TODAY,
      languageModel: model,
    });

    expect(project(second)).toEqual(project(first));
  });
});
