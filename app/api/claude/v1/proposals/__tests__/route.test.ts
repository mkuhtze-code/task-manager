import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

/**
 * Agent/Claude proposal capture must use the same learned deterministic
 * lexicon as typed Capture. Only auth and Supabase are mocked.
 */

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  insert: vi.fn(),
  authenticate: vi.fn(),
  dictionaryRows: [] as Array<{ source_token: string; target_token: string }>,
  learnedRows: [] as Array<Record<string, unknown>>,
}));

vi.mock('@/lib/supabaseAdmin', () => ({ supabaseAdmin: { from: mocks.from } }));
vi.mock('@/lib/claudeAuth', () => ({ authenticateClaudeRequest: (...args: unknown[]) => mocks.authenticate(...args) }));

import { POST } from '../route';
import { interpretCapture } from '@/lib/capture/interpret';
import { learnedRulesFromModel, reconcileLearnedRules } from '@/lib/speech/learnedRuleSync';
import {
  emptyPersonalLanguageModel,
  type PersonalLanguageModel,
} from '@/lib/speech/types';

const REQUEST_ID = '123e4567-e89b-42d3-a456-426614174000';
const BODY_TEXT = 'Call hendo about the quote.';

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
    maybeSingle: async () => ({ data: null, error: null }),
    single: async () => ({
      data: { id: 'batch-1', created_at: '2026-12-01T09:00:00.000Z', expires_at: '2026-12-08T09:00:00.000Z' },
      error: null,
    }),
    then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve({ data: rows, error: null }).then(resolve, reject),
  };
  return builder;
}

function request() {
  return new NextRequest('https://dokkit.space/app/api/claude/v1/proposals', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ rawText: BODY_TEXT, requestId: REQUEST_ID, timeZone: 'UTC' }),
  });
}

async function titles(response: Response): Promise<string[]> {
  const body = await response.json() as { proposals?: Array<{ title?: string }> };
  return (body.proposals ?? []).map((proposal) => proposal.title ?? '').sort();
}

async function readOnce(response: Response): Promise<{ status: number; titles: string[] }> {
  return { status: response.status, titles: await titles(response) };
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

describe('agent proposal capture uses the learned deterministic lexicon', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.dictionaryRows = [];
    mocks.learnedRows = [];
    mocks.authenticate.mockResolvedValue({ ok: true, userId: 'user-1', tokenId: 'token-1' });
    mocks.from.mockImplementation((table: string) => query(table));
  });

  it('applies a correction that exists only in the personal model', async () => {
    const model = personalModel();
    mocks.learnedRows = learnedRulesFromModel(model);

    const result = await readOnce(await POST(request()));
    const typed = interpretCapture({
      text: BODY_TEXT,
      source: 'text',
      todayIso: '2026-12-01',
      userId: 'user-1',
      lexicon: [],
      languageModel: model,
    });

    expect(result.status).toBe(201);
    expect(result.titles.join(' ')).toContain('Henderson');
    expect(mocks.dictionaryRows).toEqual([]);
    expect(result.titles).toEqual(typed.proposals.map((proposal) => proposal.summary).sort());
  });

  it('applies an accepted correction exactly as typed capture does', async () => {
    mocks.dictionaryRows = [{ source_token: 'hendo', target_token: 'Henderson' }];

    const result = await readOnce(await POST(request()));
    const typed = interpretCapture({
      text: BODY_TEXT,
      source: 'text',
      todayIso: '2026-12-01',
      userId: 'user-1',
      lexicon: [],
      acceptedCorrections: mocks.dictionaryRows,
    });

    expect(result.status).toBe(201);
    expect(result.titles.join(' ')).toContain('Henderson');
    expect(result.titles).toEqual(typed.proposals.map((proposal) => proposal.summary).sort());
  });

  it('stops applying a rule the personal model no longer produces', async () => {
    const model = personalModel();
    const stored = learnedRulesFromModel(model);
    const removed = { ...model, vocabulary: [] };
    const reconciled = reconcileLearnedRules(stored, removed);

    expect(reconciled.stale).toEqual(
      stored.map(({ source_token, target_token }) => ({ source_token, target_token })),
    );
    mocks.learnedRows = reconciled.current;

    const result = await readOnce(await POST(request()));
    const typed = interpretCapture({
      text: BODY_TEXT,
      source: 'text',
      todayIso: '2026-12-01',
      userId: 'user-1',
      lexicon: [],
      languageModel: removed,
    });

    expect(result.status).toBe(201);
    expect(result.titles.join(' ')).toContain('hendo');
    expect(result.titles.join(' ')).not.toContain('Henderson');
    expect(result.titles).toEqual(typed.proposals.map((proposal) => proposal.summary).sort());
  });

  it('leaves the text unchanged when no rule applies', async () => {
    const result = await readOnce(await POST(request()));
    const typed = interpretCapture({
      text: BODY_TEXT,
      source: 'text',
      todayIso: '2026-12-01',
      userId: 'user-1',
      lexicon: [],
      acceptedCorrections: [],
    });

    expect(result.status).toBe(201);
    expect(result.titles.join(' ')).toContain('hendo');
    expect(result.titles.join(' ')).not.toContain('Henderson');
    expect(result.titles).toEqual(typed.proposals.map((proposal) => proposal.summary).sort());
  });
});
