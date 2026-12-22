import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  warn: vi.fn(),
}));

vi.mock('@/lib/supabaseClient', () => ({
  supabase: { from: (...args: unknown[]) => mocks.from(...args) },
}));

import { loadJobWorkspace } from '@/lib/jobs/loadJobWorkspace';

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

const JOB = { id: 'job-1', name: 'Test Job 1', user_id: 'user-1' };

function chainFor(result: { data: unknown; error: unknown }) {
  const chain: Record<string, unknown> = {};
  chain.select = () => chain;
  chain.eq = () => chain;
  chain.neq = () => chain;
  chain.order = () => chain;
  chain.limit = () => chain;
  chain.not = () => chain;
  chain.in = () => chain;
  chain.maybeSingle = () => Promise.resolve(result);
  chain.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject);
  return chain;
}

function stubTables(aliasResultFor: (selection: string) => { data: unknown; error: unknown }) {
  mocks.from.mockImplementation((table: string) => {
    if (table === 'jobs') {
      const chain: Record<string, unknown> = {};
      chain.select = () => chain;
      chain.eq = () => chain;
      chain.neq = () => chain;
      chain.order = () => chain;
      chain.maybeSingle = () => Promise.resolve({ data: JOB, error: null });
      chain.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve({ data: [], error: null }).then(resolve, reject);
      return chain;
    }
    if (table === 'tasks' || table === 'meetings' || table === 'surface_events' || table === 'subtasks') {
      return chainFor({ data: [], error: null });
    }
    if (table === 'entity_aliases') {
      let selection = '';
      const chain: Record<string, unknown> = {};
      chain.select = (columns: string) => { selection = columns; return chain; };
      chain.eq = () => chain;
      chain.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve(aliasResultFor(selection)).then(resolve, reject);
      return chain;
    }
    return chainFor({ data: [], error: null });
  });
}

describe('loadJobWorkspace name recognition', () => {
  it('falls back to the core alias columns when the full query fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(mocks.warn);
    stubTables((selection) => {
      if (selection.includes('source')) {
        return { data: null, error: { message: 'column entity_aliases.source does not exist' } };
      }
      return {
        data: [{ alias: 'tj1', entity_type: 'job', entity_id: 'job-1' }],
        error: null,
      };
    });

    const result = await loadJobWorkspace('job-1', 'user-1');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.entityAliases).toEqual([
      { alias: 'tj1', entityType: 'job', entityId: 'job-1', active: true },
    ]);
    expect(result.warnings).not.toContain("Saved Job name recognition couldn't load");
    expect(mocks.warn).not.toHaveBeenCalled();
  });

  it('keeps the Job loaded with a warning when both alias queries fail', async () => {
    vi.spyOn(console, 'warn').mockImplementation(mocks.warn);
    stubTables(() => ({ data: null, error: { message: 'relation entity_aliases does not exist' } }));

    const result = await loadJobWorkspace('job-1', 'user-1');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.job.name).toBe('Test Job 1');
    expect(result.entityAliases).toEqual([]);
    expect(result.warnings).toContain("Saved Job name recognition couldn't load");
    expect(mocks.warn).toHaveBeenCalled();
  });
});
