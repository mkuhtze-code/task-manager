// lib/thinking/__tests__/predictionOutcomeClose.test.ts
//
// A carry or skip used to leave its prediction open forever: no row was
// written, so the ledger never held the result and carry hazard could not be
// learned. Expired calls had a closed_at but no outcome. These tests cover the
// terminal rows and check that no minutes are invented.

import { describe, it, expect, beforeEach, vi } from 'vitest';
vi.mock('@/lib/supabaseClient', () => ({ supabase: null }));

import {
  clearBuffer,
  getBuffer,
  logPrediction,
  expireStaleOpenPredictions,
} from '../evidence';
import { logResolvedOutcome } from '../evidence/predictionLog';
import { closeCompletionLoop } from '../evidence/closeCompletionLoop';

function openPrediction(over: { taskId?: string; taskText?: string } = {}) {
  logPrediction({
    user_id: 'u1',
    task_id: over.taskId ?? 'task-1',
    task_text: over.taskText ?? 'Fit door hardware',
    cluster_label: 'fit door',
    cluster_count: 2,
    estimated_mins: 40,
    suggested_mins: 40,
    confidence: 'medium',
    actual_mins: null,
    completed_at: null,
    outcome_kind: null,
  });
}

beforeEach(() => {
  clearBuffer();
});

describe('logResolvedOutcome', () => {
  it('closes the open prediction on a carry and writes no minutes', async () => {
    openPrediction();

    const row = await logResolvedOutcome({
      userId: 'u1',
      taskId: 'task-1',
      taskText: 'Fit door hardware',
      estimateMins: 40,
      outcomeKind: 'carry',
    });

    expect(row?.outcome_kind).toBe('carry');
    expect(row?.actual_mins).toBeNull();
    expect(row?.completed_at).not.toBeNull();

    const stored = getBuffer()[0];
    expect(stored.outcome_kind).toBe('carry');
    expect(stored.actual_mins).toBeNull();
    expect(stored.completed_at).not.toBeNull();
  });

  it('writes a closed row when the task had no open prediction', async () => {
    const row = await logResolvedOutcome({
      userId: 'u1',
      taskId: 'task-9',
      taskText: 'Clear the gutter',
      estimateMins: 45,
      outcomeKind: 'skip',
    });

    expect(row?.actual_mins).toBeNull();
    expect(row?.actual_source).toBeNull();
    expect(row?.outcome_kind).toBe('skip');
    expect(row?.estimated_mins).toBe(45);
    expect(row?.decision_id).toBe('dec_task-9');
    expect(row?.completed_at).not.toBeNull();
  });

  it('does not close the same call twice', async () => {
    openPrediction();

    await logResolvedOutcome({
      userId: 'u1',
      taskId: 'task-1',
      taskText: 'Fit door hardware',
      outcomeKind: 'carry',
    });
    const second = await logResolvedOutcome({
      userId: 'u1',
      taskId: 'task-1',
      taskText: 'Fit door hardware',
      outcomeKind: 'skip',
      completedAt: '2026-12-09T10:00:00.000Z',
    });

    // The first result stays on the captured call; the second gets its own row.
    expect(getBuffer()[0].outcome_kind).toBe('carry');
    expect(second?.outcome_kind).toBe('skip');
  });

  it('ignores a missing user or text', async () => {
    expect(
      await logResolvedOutcome({
        userId: null,
        taskText: 'Fit door hardware',
        outcomeKind: 'carry',
      })
    ).toBeNull();
    expect(
      await logResolvedOutcome({
        userId: 'u1',
        taskText: '   ',
        outcomeKind: 'skip',
      })
    ).toBeNull();
  });
});

describe('expireStaleOpenPredictions', () => {
  it('marks a stale open call expired', async () => {
    logPrediction({
      user_id: 'u1',
      task_id: 'task-old',
      task_text: 'Old idea',
      cluster_label: null,
      cluster_count: 0,
      estimated_mins: 20,
      suggested_mins: null,
      confidence: 'low',
      actual_mins: null,
      completed_at: null,
      outcome_kind: null,
      logged_at: '2026-01-01T00:00:00.000Z',
    });

    const count = await expireStaleOpenPredictions({
      userId: 'u1',
      asOf: '2026-01-20T00:00:00.000Z',
    });

    expect(count).toBe(1);
    expect(getBuffer()[0].completed_at).toBe('2026-01-20T00:00:00.000Z');
    expect(getBuffer()[0].outcome_kind).toBe('expired');
    expect(getBuffer()[0].actual_mins).toBeNull();
  });
});

describe('closeCompletionLoop', () => {
  it('records a carry result for a task that moved', async () => {
    openPrediction({ taskId: 'task-1', taskText: 'Fit door hardware' });

    closeCompletionLoop({
      userId: 'u1',
      taskId: 'task-1',
      taskText: 'Fit door hardware',
      estimateMins: 40,
      history: [],
      clusters: [],
      realityOutcome: 'carried',
    });

    await new Promise((resolve) => setTimeout(resolve, 0));

    const stored = getBuffer().find((e) => e.task_id === 'task-1');
    expect(stored?.outcome_kind).toBe('carry');
    expect(stored?.actual_mins).toBeNull();
  });

  it('records a skip result for a task that was skipped', async () => {
    openPrediction({ taskId: 'task-2', taskText: 'Book the van' });

    closeCompletionLoop({
      userId: 'u1',
      taskId: 'task-2',
      taskText: 'Book the van',
      estimateMins: 20,
      history: [],
      clusters: [],
      realityOutcome: 'skipped',
    });

    await new Promise((resolve) => setTimeout(resolve, 0));

    const stored = getBuffer().find((e) => e.task_id === 'task-2');
    expect(stored?.outcome_kind).toBe('skip');
    expect(stored?.actual_mins).toBeNull();
  });
});
