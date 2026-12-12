import { describe, it, expect } from 'vitest';
import {
  buildRuntimeObservations,
  lookupTaskSignals,
} from '@/lib/thinking/runtimeObservations';
import type { HistoricalTask } from '@/lib/taskIntelligence';

function hist(partial: Partial<HistoricalTask> & { text: string }): HistoricalTask {
  return {
    text: partial.text,
    actual_mins: partial.actual_mins ?? 30,
    location_text: partial.location_text ?? null,
    lat: partial.lat ?? null,
    lng: partial.lng ?? null,
    job_id: partial.job_id ?? null,
    created_at: partial.created_at ?? '2026-03-01T09:00:00.000Z',
    completed_at: partial.completed_at ?? '2026-03-01T10:00:00.000Z',
    intended_time: partial.intended_time ?? null,
  };
}

describe('runtimeObservations', () => {
  it('shares one cluster match for duration and behaviour', () => {
    const history: HistoricalTask[] = [];
    for (let i = 0; i < 5; i++) {
      history.push(
        hist({
          text: 'Update website',
          actual_mins: 40 + i,
          created_at: `2026-03-0${i + 1}T09:00:00.000Z`,
          completed_at: `2026-03-0${i + 2}T09:00:00.000Z`,
        })
      );
    }

    const runtime = buildRuntimeObservations(history);
    const signals = lookupTaskSignals('Update website homepage', runtime);

    expect(signals.estimate).not.toBeNull();
    expect(signals.estimate!.suggestedMins).toBeGreaterThan(0);
    expect(signals.sameDayRate).not.toBeNull();
    expect(signals.sameDayEvidenceSource).toBe('text');
    expect(signals.sameDayRate!).toBeLessThan(0.4);
    expect(signals.explainBehaviour).toMatch(/moves forward|carried/i);
    expect(signals.explainDuration).toMatch(/≈/);
  });

  it('learns a stable day-part from repeated explicit intended times', () => {
    const history = [
      hist({ text: 'Prepare supplier quote', intended_time: '09:00' }),
      hist({ text: 'Prepare supplier quote', intended_time: '09:30' }),
      hist({ text: 'Prepare supplier quote', intended_time: '10:00' }),
      hist({ text: 'Prepare supplier quote', intended_time: '10:30' }),
      hist({ text: 'Prepare supplier quote', intended_time: '15:00' }),
    ];
    const runtime = buildRuntimeObservations(history);
    const signals = lookupTaskSignals('Prepare supplier quote', runtime);
    expect(signals.preferredDayPart).toBe('morning');
    expect(signals.dayPartSamples).toBe(5);
  });

  it('caps runtime evidence to the newest 300 completions regardless of input order', () => {
    const history = Array.from({ length: 305 }, (_, index) =>
      hist({
        text: 'Repeated service follow-up',
        actual_mins: 20 + index,
        created_at: new Date(Date.UTC(2026, 0, 1 + index)).toISOString(),
        completed_at: new Date(Date.UTC(2026, 0, 1 + index, 1)).toISOString(),
      })
    );
    const runtime = buildRuntimeObservations(history);
    expect(runtime.history).toHaveLength(300);
    expect(runtime.history[0].actual_mins).toBe(324);
    expect(runtime.history[299].actual_mins).toBe(25);
  });

  it('prefers qualified job history for same-day and day-part affinity', () => {
    const history: HistoricalTask[] = [
      ...Array.from({ length: 4 }, (_, index) => hist({
        text: 'Site inspection',
        job_id: 'job-current',
        intended_time: '15:00',
        created_at: `2026-04-0${index + 1}T09:00:00.000Z`,
        completed_at: `2026-04-0${index + 1}T15:00:00.000Z`,
      })),
      ...Array.from({ length: 4 }, (_, index) => hist({
        text: 'Site inspection',
        job_id: 'job-other',
        intended_time: '09:00',
        created_at: `2026-04-0${index + 1}T09:00:00.000Z`,
        completed_at: `2026-04-1${index + 1}T09:00:00.000Z`,
      })),
    ];
    // The fixture timestamps are UTC. Pin the zone so the assertion does not
    // depend on the machine running the test.
    const runtime = buildRuntimeObservations(history, { timezone: 'UTC' });
    const signals = lookupTaskSignals('Site inspection', runtime, { jobId: 'job-current' });
    expect(signals.sameDayRate).toBe(1);
    expect(signals.sameDaySamples).toBe(4);
    expect(signals.sameDayEvidenceSource).toBe('context');
    expect(signals.preferredDayPart).toBe('afternoon');
    expect(signals.dayPartSamples).toBe(4);
  });

  it('uses saved-place history as contextual evidence when a job is absent', () => {
    const history = Array.from({ length: 4 }, (_, index) => hist({
      text: 'Site inspection',
      location_text: 'Mellons Bay',
      intended_time: '15:00',
      created_at: `2026-05-0${index + 1}T09:00:00.000Z`,
      completed_at: `2026-05-0${index + 1}T15:00:00.000Z`,
    }));
    // UTC fixture timestamps: pin the zone instead of inheriting the host's.
    const runtime = buildRuntimeObservations(history, { timezone: 'UTC' });
    const signals = lookupTaskSignals('Site inspection', runtime, { locationText: 'Mellons Bay' });
    expect(signals.sameDayEvidenceSource).toBe('context');
    expect(signals.sameDayRate).toBe(1);
    expect(signals.sameDaySamples).toBe(4);
  });

  it('returns empty signals for blank text', () => {
    const runtime = buildRuntimeObservations([]);
    const signals = lookupTaskSignals('   ', runtime);
    expect(signals.estimate).toBeNull();
    expect(signals.matchedLabel).toBeNull();
  });

  it('carries a hazard for a kind of work that keeps moving to a later day', () => {
    const history = Array.from({ length: 4 }, (_, index) =>
      hist({
        text: 'Chase supplier invoice',
        created_at: `2026-03-0${index + 1}T09:00:00.000Z`,
        completed_at: `2026-03-0${index + 3}T09:00:00.000Z`,
      })
    );
    const runtime = buildRuntimeObservations(history);
    const signals = lookupTaskSignals('Chase supplier invoice', runtime);

    expect(signals.multiChannel).not.toBeNull();
    expect(signals.multiChannel!.clusterId).not.toBeNull();
    expect(signals.multiChannel!.carryHazard).toBeGreaterThanOrEqual(0.9);
    expect(signals.multiChannel!.totalSampleCount).toBe(4);
    expect(signals.explainBehaviour).toMatch(/moves forward \(100% of 4/);
  });

  it('carries no hazard for a kind of work that always finishes same day', () => {
    const history = Array.from({ length: 4 }, (_, index) =>
      hist({
        text: 'Chase supplier invoice',
        created_at: `2026-03-0${index + 1}T09:00:00.000Z`,
        completed_at: `2026-03-0${index + 1}T15:00:00.000Z`,
      })
    );
    // UTC fixture timestamps: pin the zone so same-day evidence is stable.
    const runtime = buildRuntimeObservations(history, { timezone: 'UTC' });
    const signals = lookupTaskSignals('Chase supplier invoice', runtime);

    expect(signals.multiChannel).not.toBeNull();
    expect(signals.multiChannel!.carryHazard).toBe(0);
  });

  it('gives unmatched work no carry hazard from the user-wide rate', () => {
    const history = Array.from({ length: 4 }, (_, index) =>
      hist({
        text: 'Chase supplier invoice',
        created_at: `2026-03-0${index + 1}T09:00:00.000Z`,
        completed_at: `2026-03-0${index + 3}T09:00:00.000Z`,
      })
    );
    const runtime = buildRuntimeObservations(history);
    const signals = lookupTaskSignals('Rebuild the garden wall', runtime);

    expect(signals.multiChannel).toBeNull();
  });

  it('does not count one busy day as seven independent readings', () => {
    const history = Array.from({ length: 7 }, (_, index) =>
      hist({
        text: 'Fit door hardware',
        actual_mins: 40,
        created_at: `2026-03-01T${String(9 + index).padStart(2, '0')}:00:00.000Z`,
        completed_at: `2026-03-01T${String(9 + index).padStart(2, '0')}:59:00.000Z`,
      })
    );
    const runtime = buildRuntimeObservations(history);
    const signals = lookupTaskSignals('Fit door hardware', runtime);

    expect(signals.workLeaf?.cleanDurationMins).toHaveLength(7);
    expect(signals.hierarchicalDuration?.confidence.overall).toBe('low');
  });

  it('counts the same evidence as strong when it comes from seven days', () => {
    const history = Array.from({ length: 7 }, (_, index) =>
      hist({
        text: 'Fit door hardware',
        actual_mins: 40,
        created_at: `2026-03-0${index + 1}T09:00:00.000Z`,
        completed_at: `2026-03-0${index + 1}T10:00:00.000Z`,
      })
    );
    const runtime = buildRuntimeObservations(history);
    const signals = lookupTaskSignals('Fit door hardware', runtime);

    expect(signals.workLeaf?.cleanDurationMins).toHaveLength(7);
    expect(signals.hierarchicalDuration?.confidence.overall).toBe('high');
  });

  it('leans on the recent timing when the work got slower', () => {
    const history = Array.from({ length: 8 }, (_, index) =>
      hist({
        text: 'Fit door hardware',
        actual_mins: index < 4 ? 30 : 90,
        created_at: `2026-03-0${index + 1}T09:00:00.000Z`,
        completed_at: `2026-03-0${index + 1}T10:00:00.000Z`,
      })
    );
    const signals = lookupTaskSignals(
      'Fit door hardware',
      buildRuntimeObservations(history)
    );

    expect(signals.regime?.shifted).toBe(true);
    expect(signals.regime?.direction).toBe('up');
    // The whole history alone would read 60m.
    expect(signals.hierarchicalDuration?.distribution.expectedMins).toBe(90);
    expect(signals.explainDuration).toContain('slower lately');
    expect(signals.hierarchicalDuration?.reasons.join(' ')).toContain('regime up');
  });

  it('keeps the whole history when the pace did not move', () => {
    const history = Array.from({ length: 8 }, (_, index) =>
      hist({
        text: 'Fit door hardware',
        actual_mins: 30,
        created_at: `2026-03-0${index + 1}T09:00:00.000Z`,
        completed_at: `2026-03-0${index + 1}T10:00:00.000Z`,
      })
    );
    const signals = lookupTaskSignals(
      'Fit door hardware',
      buildRuntimeObservations(history)
    );

    expect(signals.regime?.shifted).toBe(false);
    expect(signals.hierarchicalDuration?.distribution.expectedMins).toBe(30);
    expect(signals.explainDuration).not.toContain('lately');
  });

  it('lowers confidence when the timings of one kind of work disagree', () => {
    const days = Array.from({ length: 7 }, (_, index) =>
      `2026-03-0${index + 1}`
    );
    const steady = days.map((day) =>
      hist({
        text: 'Fit door hardware',
        actual_mins: 40,
        created_at: `${day}T09:00:00.000Z`,
        completed_at: `${day}T10:00:00.000Z`,
      })
    );
    const disagreeing = days.map((day, index) =>
      hist({
        text: 'Fit door hardware',
        actual_mins: [90, 92, 88, 40, 45, 30, 91][index],
        created_at: `${day}T09:00:00.000Z`,
        completed_at: `${day}T10:00:00.000Z`,
      })
    );

    const steadySignals = lookupTaskSignals(
      'Fit door hardware',
      buildRuntimeObservations(steady)
    );
    const disagreeingSignals = lookupTaskSignals(
      'Fit door hardware',
      buildRuntimeObservations(disagreeing)
    );

    expect(steadySignals.hierarchicalDuration?.confidence.contradiction).toBe(
      'none'
    );
    expect(disagreeingSignals.hierarchicalDuration?.confidence.contradiction).toBe(
      'partial'
    );
    expect(steadySignals.hierarchicalDuration?.confidence.overall).toBe('high');
    expect(disagreeingSignals.hierarchicalDuration?.confidence.overall).toBe(
      'medium'
    );
  });

  it('reads aged evidence as stale and lowers confidence for it', () => {
    const history = Array.from({ length: 7 }, (_, index) =>
      hist({
        text: 'Fit door hardware',
        actual_mins: 40,
        created_at: `2026-03-0${index + 1}T09:00:00.000Z`,
        completed_at: `2026-03-0${index + 1}T10:00:00.000Z`,
      })
    );

    const fresh = lookupTaskSignals(
      'Fit door hardware',
      buildRuntimeObservations(history, {
        updatedAt: '2026-03-20T00:00:00.000Z',
      })
    );
    const aged = lookupTaskSignals(
      'Fit door hardware',
      buildRuntimeObservations(history, {
        updatedAt: '2026-12-09T00:00:00.000Z',
      })
    );
    const noClock = lookupTaskSignals(
      'Fit door hardware',
      buildRuntimeObservations(history)
    );

    expect(fresh.hierarchicalDuration?.confidence.staleness).toBe('current');
    expect(fresh.hierarchicalDuration?.confidence.overall).toBe('high');
    expect(aged.hierarchicalDuration?.confidence.staleness).toBe('stale');
    expect(aged.hierarchicalDuration?.confidence.overall).toBe('medium');
    // No clock from the caller: evidence is not called stale.
    expect(noClock.hierarchicalDuration?.confidence.staleness).toBe('current');
  });

  it('reuses runtime observations for the same history and options', () => {
    const history = Array.from({ length: 12 }, (_, index) =>
      hist({
        text: 'Update website',
        actual_mins: 40 + index,
        created_at: `2026-03-${String(index + 1).padStart(2, '0')}T09:00:00.000Z`,
        completed_at: `2026-03-${String(index + 1).padStart(2, '0')}T10:00:00.000Z`,
      })
    );

    const first = buildRuntimeObservations(history);
    const second = buildRuntimeObservations(history);
    expect(second).toBe(first);

    const tuned = buildRuntimeObservations(history, { softFloorMins: 45 });
    expect(tuned).not.toBe(first);
    expect(tuned.softFloorMins).toBe(45);
  });

  it('reuses task signals per runtime, text and context', () => {
    const history = Array.from({ length: 6 }, (_, index) =>
      hist({
        text: 'Update website',
        actual_mins: 40 + index,
        created_at: `2026-03-0${index + 1}T09:00:00.000Z`,
        completed_at: `2026-03-0${index + 1}T10:00:00.000Z`,
      })
    );
    const runtime = buildRuntimeObservations(history);

    const first = lookupTaskSignals('Update website homepage', runtime);
    const second = lookupTaskSignals('Update website homepage', runtime);
    expect(second).toBe(first);

    const withContext = lookupTaskSignals('Update website homepage', runtime, {
      jobId: 'job-1',
    });
    expect(withContext).not.toBe(first);
  });
});
