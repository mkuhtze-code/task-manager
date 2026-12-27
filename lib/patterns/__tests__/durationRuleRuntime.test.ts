import { describe, expect, it } from 'vitest';
import { buildRuntimeObservations, lookupTaskSignals } from '@/lib/thinking/runtimeObservations';
import type { HistoricalTask } from '@/lib/taskIntelligence';

describe('standing duration rules at capture', () => {
  it('offers the confirmed standing rule instead of the learned estimate', () => {
    const history: HistoricalTask[] = Array.from({ length: 4 }, (_, index) => ({
      text: 'Site visit at Matakana',
      actual_mins: 90,
      estimate_mins: 90,
      created_at: `2026-03-0${index + 1}T08:00:00.000Z`,
      completed_at: `2026-03-0${index + 2}T09:00:00.000Z`,
    }));

    const withoutRule = buildRuntimeObservations(history);
    expect(lookupTaskSignals('Site visit at Matakana', withoutRule).estimate!.suggestedMins).not.toBe(240);

    const withRule = buildRuntimeObservations(history, {
      durationRules: [
        { id: 'rule-1', label: 'Matakana', tokens: ['matakana'], mins: 240 },
      ],
    });
    const signals = lookupTaskSignals('Site visit at Matakana', withRule);
    expect(signals.estimate!.suggestedMins).toBe(240);
    expect(signals.explainDuration).toMatch(/standing rule/);
  });
});
