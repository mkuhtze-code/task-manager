import { describe, expect, it } from 'vitest';
import { closeCompletionLoop, historyRowFromCompletion } from '@/lib/thinking/evidence/closeCompletionLoop';
import { mapHistoryRow } from '@/lib/thinking/loadDurationHistory';
import { buildCompletionPatch } from '@/lib/today/completionPatch';
import { trainableActualMins } from '@/lib/thinking/durationQuality';

const baseHints = {
  estimateMins: 60,
  createdAt: '2026-12-09T08:00:00.000Z',
  completedAt: '2026-12-09T11:00:00.000Z',
};

describe('duration provenance — closeCompletionLoop', () => {
  it('marks a timed completion as measured', () => {
    const loop = closeCompletionLoop({
      userId: null,
      taskId: null,
      taskText: 'Install flashing',
      estimateMins: 30,
      measuredMins: 42,
      history: [],
      clusters: [],
      outcomeKind: 'done',
      realityOutcome: 'done',
      hints: baseHints,
    });

    expect(loop.actualForDb).toBe(42);
    expect(loop.trainMins).toBe(42);
    expect(loop.source).toBe('measured');
    expect(loop.actualSource).toBe('measured');
  });

  it('marks an inferred completion as lifecycle', () => {
    const loop = closeCompletionLoop({
      userId: null,
      taskId: null,
      taskText: 'Install flashing',
      estimateMins: 60,
      measuredMins: 0,
      history: [],
      clusters: [],
      outcomeKind: 'done',
      realityOutcome: 'done',
      hints: baseHints,
    });

    expect(loop.actualForDb).toBeGreaterThan(0);
    expect(loop.source).toBe('lifecycle');
    expect(loop.actualSource).toBe('lifecycle');
  });

  it('stores nothing when there is no signal at all', () => {
    const loop = closeCompletionLoop({
      userId: null,
      taskId: null,
      taskText: 'Install flashing',
      estimateMins: 0,
      measuredMins: 0,
      history: [],
      clusters: [],
      outcomeKind: 'done',
      realityOutcome: 'done',
    });

    expect(loop.actualForDb).toBe(0);
    expect(loop.trainMins).toBeNull();
    expect(loop.actualSource).toBeNull();
  });
});

describe('duration provenance — completion patch', () => {
  it('writes source with the stored minutes', () => {
    const patch = buildCompletionPatch(
      { actualForDb: 42, actualSource: 'measured' },
      42.4,
      '2026-12-09T11:00:00.000Z'
    );

    expect(patch.status).toBe('done');
    expect(patch.actual_mins).toBe(42);
    expect(patch.actual_source).toBe('measured');
    expect(patch.logged_mins).toBe(42.4);
    expect(patch.completed_at).toBe('2026-12-09T11:00:00.000Z');
  });

  it('keeps an inferred value but labels it', () => {
    const patch = buildCompletionPatch({ actualForDb: 48, actualSource: 'lifecycle' }, 0);
    expect(patch.actual_mins).toBe(48);
    expect(patch.actual_source).toBe('lifecycle');
  });

  it('writes null provenance when nothing was stored', () => {
    const patch = buildCompletionPatch({ actualForDb: 0, actualSource: null }, 0);
    expect(patch.actual_mins).toBeNull();
    expect(patch.actual_source).toBeNull();
  });
});

describe('duration provenance — history mapping', () => {
  const row = {
    text: 'Install flashing',
    actual_mins: 45,
    location_text: null,
    lat: null,
    lng: null,
    job_id: null,
    created_at: '2026-12-09T08:00:00.000Z',
    completed_at: '2026-12-09T11:00:00.000Z',
    estimate_mins: 60,
    logged_mins: 45,
    due_today: false,
    surface_date: null,
    source: 'planned',
    intended_time: null,
  };

  it('keeps inferred rows out of duration training but keeps the row', () => {
    const mapped = mapHistoryRow({ ...row, actual_source: 'lifecycle' });
    expect(mapped).not.toBeNull();
    expect(mapped!.actual_mins).toBe(0);
    expect(mapped!.actual_source).toBe('lifecycle');
  });

  it('trains on measured rows', () => {
    const mapped = mapHistoryRow({ ...row, actual_source: 'measured' });
    expect(mapped!.actual_mins).toBe(45);
  });

  it('treats legacy rows without provenance as measured', () => {
    const mapped = mapHistoryRow({ ...row, actual_mins: 45 });
    expect(mapped!.actual_mins).toBe(45);
    expect(mapped!.actual_source).toBeNull();
  });

  it('only accepts measured durations for learning', () => {
    expect(trainableActualMins(45, 'measured')).toBe(45);
    expect(trainableActualMins(45, 'lifecycle')).toBeNull();
    expect(trainableActualMins(45, null)).toBe(45);
    expect(trainableActualMins(0, 'measured')).toBeNull();
  });
});

describe('duration provenance — local history rows', () => {
  const task = {
    text: 'Install flashing',
    estimate_mins: 60,
    created_at: '2026-12-09T08:00:00.000Z',
  };

  it('adds an inferred completion without a duration', () => {
    const row = historyRowFromCompletion(task, 48, 0, { actual_source: 'lifecycle' });
    expect(row.actual_mins).toBe(0);
    expect(row.actual_source).toBe('lifecycle');
  });

  it('adds a measured completion with its duration', () => {
    const row = historyRowFromCompletion(task, 42, 42, { actual_source: 'measured' });
    expect(row.actual_mins).toBe(42);
    expect(row.actual_source).toBe('measured');
  });
});
