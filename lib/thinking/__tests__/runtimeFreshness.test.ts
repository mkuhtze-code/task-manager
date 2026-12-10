import { describe, expect, it } from 'vitest';
import { buildRuntimeObservations } from '@/lib/thinking/runtimeObservations';
import type { HistoricalTask } from '@/lib/taskIntelligence';

const history: HistoricalTask[] = [
  {
    text: 'Install flashing',
    actual_mins: 45,
    location_text: null,
    lat: null,
    lng: null,
    job_id: null,
    created_at: '2026-11-01T08:00:00.000Z',
    completed_at: '2026-11-01T09:00:00.000Z',
    estimate_mins: 60,
    logged_mins: 45,
    due_today: false,
    surface_date: '2026-11-01',
    source: 'planned',
    intended_time: null,
  },
];

describe('V3 freshness and time zone inputs', () => {
  it('records the evidence clock and time zone supplied by the surface', () => {
    const runtime = buildRuntimeObservations(history, {
      updatedAt: '2026-12-10T00:00:00.000Z',
      timezone: 'Pacific/Auckland',
    });
    expect(runtime.asOf).toBe('2026-12-10T00:00:00.000Z');
    expect(runtime.timeZone).toBe('Pacific/Auckland');
  });

  it('reports a missing clock honestly instead of pretending evidence is fresh', () => {
    const runtime = buildRuntimeObservations(history);
    expect(runtime.asOf).toBeNull();
    expect(runtime.timeZone).toBeNull();
  });

  it('treats the same history as a different build when freshness changes', () => {
    const silent = buildRuntimeObservations(history);
    const dated = buildRuntimeObservations(history, {
      updatedAt: '2026-12-10T00:00:00.000Z',
      timezone: 'Pacific/Auckland',
    });
    expect(silent).not.toBe(dated);
    expect(silent.history).toHaveLength(1);
    expect(dated.history).toHaveLength(1);
  });
});
