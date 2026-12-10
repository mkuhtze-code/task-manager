import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Server route parity with typed Capture.
 *
 * These tests use the real deterministic compiler and the real email staging
 * path. Only Supabase is mocked. A learned, user-accepted correction must
 * change the staged proposal exactly as it changes the typed interpretation.
 */

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  insert: vi.fn(),
  dictionaryRows: [] as Array<{ source_token: string; target_token: string }>,
  learnedRows: [] as Array<Record<string, unknown>>,
}));

vi.mock('@/lib/supabaseAdmin', () => ({ supabaseAdmin: { from: mocks.from } }));

import { stageInboundEmail } from '../emailCapture';
import { interpretCapture } from '@/lib/capture/interpret';
import { learnedRulesFromModel, reconcileLearnedRules } from '@/lib/speech/learnedRuleSync';
import {
  emptyPersonalLanguageModel,
  type PersonalLanguageModel,
} from '@/lib/speech/types';

const TODAY = '2026-12-01';
const REFERENCE = new Date('2026-12-01T09:00:00.000Z');
const BODY = 'Call hendo about the quote.';
const EMAIL = `Subject: Quote\nFrom: sender@example.com\n\n${BODY}`;

function query(table: string) {
  const rows =
    table === 'capture_speech_dictionary'
      ? mocks.dictionaryRows
      : table === 'capture_learned_rules'
        ? mocks.learnedRows
        : table === 'tasks' || table === 'jobs' || table === 'saved_places'
          ? []
          : null;
  const builder: any = {
    select: () => builder,
    eq: () => builder,
    neq: () => builder,
    insert: (value: unknown) => {
      mocks.insert(table, value);
      return builder;
    },
    maybeSingle: async () => ({
      data: table === 'user_settings' ? { timezone: 'UTC' } : null,
      error: null,
    }),
    single: async () => ({
      data: { id: 'batch-1', created_at: '2026-12-01T09:00:00.000Z', expires_at: '2026-12-08T09:00:00.000Z' },
      error: null,
    }),
    then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve({ data: rows, error: null }).then(resolve, reject),
  };
  return builder;
}

function summaries(proposals: Array<{ summary?: string; title?: string }>): string[] {
  return proposals.map((proposal) => proposal.summary ?? proposal.title ?? '').sort();
}

function personalModel(): PersonalLanguageModel {
  return {
    ...emptyPersonalLanguageModel('user-1'),
    vocabulary: [{
      spoken: 'hendo',
      preferred: 'Henderson',
      evidenceCount: 3,
      source: 'explicit_correction',
      lastEvidenceAt: '2026-12-01T09:00:00.000Z',
    }],
  };
}

describe('email ingest uses the learned deterministic lexicon', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.dictionaryRows = [];
    mocks.learnedRows = [];
    mocks.from.mockImplementation((table: string) => query(table));
  });

  it('applies a correction that exists only in the personal model', async () => {
    const model = personalModel();
    // The server never sees the browser model. It reads the mirrored rows the
    // device writes from that same model.
    mocks.learnedRows = learnedRulesFromModel(model);

    const staged = await stageInboundEmail('user-1', EMAIL, 'UTC', REFERENCE);
    const typed = interpretCapture({
      text: BODY,
      source: 'text',
      todayIso: TODAY,
      userId: 'user-1',
      lexicon: [],
      languageModel: model,
    });

    expect(staged).not.toBeNull();
    expect(summaries(staged!.proposals).join(' ')).toContain('Henderson');
    expect(mocks.dictionaryRows).toEqual([]);
    expect(summaries(staged!.proposals)).toEqual(summaries(typed.proposals));
  });

  it('stops applying a rule the personal model no longer produces', async () => {
    const model = personalModel();
    const stored = learnedRulesFromModel(model);
    const removed = { ...model, vocabulary: [] };

    const reconciled = reconcileLearnedRules(stored, removed);
    expect(reconciled.stale).toEqual(
      stored.map(({ source_token, target_token }) => ({ source_token, target_token })),
    );
    expect(reconciled.current).toEqual([]);
    mocks.learnedRows = reconciled.current;

    const staged = await stageInboundEmail('user-1', EMAIL, 'UTC', REFERENCE);
    const typed = interpretCapture({
      text: BODY,
      source: 'text',
      todayIso: TODAY,
      userId: 'user-1',
      lexicon: [],
      languageModel: removed,
      acceptedCorrections: [],
    });

    expect(staged).not.toBeNull();
    expect(summaries(staged!.proposals).join(' ')).toContain('hendo');
    expect(summaries(staged!.proposals).join(' ')).not.toContain('Henderson');
    expect(summaries(staged!.proposals)).toEqual(summaries(typed.proposals));
  });

  it('applies an accepted correction exactly as typed capture does', async () => {
    mocks.dictionaryRows = [{ source_token: 'hendo', target_token: 'Henderson' }];

    const staged = await stageInboundEmail('user-1', EMAIL, 'UTC', REFERENCE);
    const typed = interpretCapture({
      text: BODY,
      source: 'text',
      todayIso: TODAY,
      userId: 'user-1',
      lexicon: [],
      acceptedCorrections: mocks.dictionaryRows,
    });

    expect(staged).not.toBeNull();
    expect(summaries(staged!.proposals).join(' ')).toContain('Henderson');
    expect(summaries(staged!.proposals)).toEqual(summaries(typed.proposals));
  });

  it('leaves the text unchanged when no rule applies', async () => {
    const staged = await stageInboundEmail('user-1', EMAIL, 'UTC', REFERENCE);
    const typed = interpretCapture({
      text: BODY,
      source: 'text',
      todayIso: TODAY,
      userId: 'user-1',
      lexicon: [],
      acceptedCorrections: [],
    });

    expect(staged).not.toBeNull();
    expect(summaries(staged!.proposals).join(' ')).toContain('hendo');
    expect(summaries(staged!.proposals).join(' ')).not.toContain('Henderson');
    expect(summaries(staged!.proposals)).toEqual(summaries(typed.proposals));
  });

  it('keeps capture working when the learned-rules table is unavailable', async () => {
    mocks.from.mockImplementation((table: string) => {
      const builder = query(table);
      if (table !== 'capture_learned_rules') return builder;
      const missing: any = {
        select: () => missing,
        eq: () => missing,
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
          Promise.resolve({ data: null, error: { message: 'relation does not exist' } }).then(resolve, reject),
      };
      return missing;
    });

    const staged = await stageInboundEmail('user-1', EMAIL, 'UTC', REFERENCE);

    expect(staged).not.toBeNull();
    expect(summaries(staged!.proposals).join(' ')).toContain('hendo');
  });

  it('keeps capture working when the dictionary table is unavailable', async () => {
    mocks.from.mockImplementation((table: string) => {
      const builder = query(table);
      if (table !== 'capture_speech_dictionary') return builder;
      const missing: any = {
        select: () => missing,
        eq: () => missing,
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
          Promise.resolve({ data: null, error: { message: 'relation does not exist' } }).then(resolve, reject),
      };
      return missing;
    });

    const staged = await stageInboundEmail('user-1', EMAIL, 'UTC', REFERENCE);

    expect(staged).not.toBeNull();
    expect(summaries(staged!.proposals).join(' ')).toContain('hendo');
  });
});
