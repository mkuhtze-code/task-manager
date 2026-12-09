import { describe, it, expect } from 'vitest';
import { scoreCalls, type LedgerCallRow } from '@/lib/thinking/ledgerCalls';
import { decisionIdFor } from '@/lib/thinking/evidence/predictionLog';

function row(over: Partial<LedgerCallRow> = {}): LedgerCallRow {
  return {
    id: over.id ?? 'p1',
    decisionId: 'decisionId' in over ? over.decisionId ?? null : 'dec_a',
    text: over.text ?? 'Fit door hardware',
    predicted: over.predicted ?? 40,
    actual: over.actual ?? 40,
    when: over.when ?? '2026-12-01T10:00:00.000Z',
  };
}

describe('scoreCalls', () => {
  it('counts a re-estimate of one decision once, using the newest verdict', () => {
    const score = scoreCalls([
      row({
        id: 'p1',
        decisionId: 'dec_a',
        predicted: 40,
        actual: 90,
        when: '2026-12-01T10:00:00.000Z',
      }),
      row({
        id: 'p2',
        decisionId: 'dec_a',
        predicted: 90,
        actual: 92,
        when: '2026-12-02T10:00:00.000Z',
      }),
    ]);

    expect(score.total).toBe(1);
    expect(score.reEstimated).toBe(1);
    expect(score.calls[0].predicted).toBe(90);
    expect(score.calls[0].held).toBe(true);
  });

  it('splits calls that held from calls that ran long or short', () => {
    const score = scoreCalls([
      row({ id: 'p1', decisionId: 'dec_a', predicted: 40, actual: 42 }),
      row({ id: 'p2', decisionId: 'dec_b', predicted: 40, actual: 70 }),
      row({ id: 'p3', decisionId: 'dec_c', predicted: 40, actual: 20 }),
      row({ id: 'p4', decisionId: 'dec_d', predicted: 40, actual: 39 }),
    ]);

    expect(score.total).toBe(4);
    expect(score.held).toBe(2);
    expect(score.tooLong).toBe(1);
    expect(score.tooShort).toBe(1);
    expect(score.share).toBeCloseTo(0.5, 6);
  });

  it('treats a row with no decision id as its own call', () => {
    const score = scoreCalls([
      row({ id: 'p1', decisionId: null, predicted: 40, actual: 40 }),
      row({ id: 'p2', decisionId: null, predicted: 40, actual: 80 }),
    ]);

    expect(score.total).toBe(2);
    expect(score.reEstimated).toBe(0);
    expect(score.held).toBe(1);
  });

  it('reports no share when there are no calls', () => {
    const score = scoreCalls([]);
    expect(score.total).toBe(0);
    expect(score.share).toBeNull();
  });
});

describe('decisionIdFor', () => {
  it('keeps one id for the same task at capture and completion', () => {
    expect(decisionIdFor({ taskId: 'task-1', taskText: 'Fit door' })).toBe(
      decisionIdFor({ taskId: 'task-1', taskText: 'Fit door' })
    );
    expect(decisionIdFor({ taskId: 'task-1', taskText: 'Fit door' })).toBe(
      'dec_task-1'
    );
  });

  it('falls back to the task text when there is no task id', () => {
    expect(decisionIdFor({ taskText: 'Fit door hardware!' })).toBe(
      'dec_fit-door-hardware'
    );
    expect(decisionIdFor({ taskText: '   ' })).toBe('dec_untitled');
  });
});
