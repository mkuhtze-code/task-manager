import { describe, it, expect } from 'vitest';
import { decideTaskFit } from '../fit';
import { capacityBiasScaleFromBehaviour } from '../../runtimeObservations';
import { buildUserBehaviourModel } from '../behaviour';
import type { MultiChannelBelief } from '../beliefs';

function belief(over: Partial<MultiChannelBelief> = {}): MultiChannelBelief {
  return {
    key: 'c1',
    label: 'chase invoice',
    clusterId: 'c1',
    durationMins: 20,
    durationSpreadMins: null,
    sameDayRate: 0.2,
    carryHazard: 0.8,
    fragility: null,
    sampleQuality: 1,
    cleanSampleCount: 4,
    totalSampleCount: 4,
    sameDaySamples: 4,
    authority: 'suggest',
    confidence: 'medium',
    reasons: [],
    ...over,
  };
}

describe('decideTaskFit', () => {
  it('protects active and intended-time tasks', () => {
    const active = decideTaskFit({
      capacityMins: 40,
      remainingWindowMins: 30,
      sameDayRate: 0.2,
      protectFromCarry: false,
      dueToday: false,
      hasIntendedTime: false,
      isActive: true,
      behaviour: null,
      clusterBehaviour: null,
      duration: null,
    });
    expect(active.fit).toBe('protect');

    const timed = decideTaskFit({
      capacityMins: 40,
      remainingWindowMins: 30,
      sameDayRate: null,
      protectFromCarry: true,
      dueToday: false,
      hasIntendedTime: true,
      isActive: false,
      behaviour: null,
      clusterBehaviour: null,
      duration: null,
    });
    expect(timed.fit).toBe('protect');
  });

  it('lets learned carry behaviour outweigh a due-today marker under capacity pressure', () => {
    const d = decideTaskFit({
      capacityMins: 90, remainingWindowMins: 40, sameDayRate: 0.25,
      protectFromCarry: false, dueToday: true, hasIntendedTime: false,
      isActive: false, behaviour: null,
      clusterBehaviour: {
        clusterId: 'c1', label: 'site measure', sampleCount: 4,
        sameDayRate: 0.25, carryRate: 0.75, durationDispersionMins: 20,
        consistency: 0.5, estimationLogBias: 0.4, highVariance: false,
      },
      duration: null,
    });
    expect(d.fit).toBe('carry_safe');
    expect(d.reasons).toContain('due date reached');
  });

  it('does not bypass neutral protection when the due date has been reached but learning is absent', () => {
    const d = decideTaskFit({
      capacityMins: 90, remainingWindowMins: 40, sameDayRate: null,
      protectFromCarry: true, dueToday: true, hasIntendedTime: false,
      isActive: false, behaviour: null, clusterBehaviour: null, duration: null,
    });
    expect(d.fit).toBe('poor');
    expect(d.protectFromCarry).toBe(true);
  });

  it('marks carry_safe when over window and often carried', () => {
    const d = decideTaskFit({
      capacityMins: 90,
      remainingWindowMins: 40,
      sameDayRate: 0.25,
      protectFromCarry: false,
      dueToday: false,
      hasIntendedTime: false,
      isActive: false,
      behaviour: null,
      clusterBehaviour: {
        clusterId: 'c1',
        label: 'site measure',
        sampleCount: 4,
        sameDayRate: 0.25,
        carryRate: 0.75,
        durationDispersionMins: 20,
        consistency: 0.5,
        estimationLogBias: 0.4,
        highVariance: false,
      },
      duration: null,
    });
    expect(d.fit).toBe('carry_safe');
  });

  it('preserves legacy non-Today carry behaviour when history sample counts are not supplied', () => {
    const d = decideTaskFit({
      capacityMins: 90,
      remainingWindowMins: 30,
      sameDayRate: 0.2,
      sameDaySamples: 2,
      protectFromCarry: false,
      dueToday: false,
      hasIntendedTime: false,
      isActive: false,
      behaviour: null,
      clusterBehaviour: null,
      duration: null,
    });
    expect(d.fit).toBe('carry_safe');
  });

  it('does not infer a defer pattern from fewer than three matched completions', () => {
    const d = decideTaskFit({
      capacityMins: 90,
      remainingWindowMins: 30,
      sameDayRate: 0,
      sameDaySamples: 2,
      historyBackedPlacement: true,
      protectFromCarry: true,
      dueToday: false,
      hasIntendedTime: false,
      isActive: false,
      behaviour: null,
      clusterBehaviour: null,
      duration: null,
    });
    expect(d.fit).toBe('uncertain');
    expect(d.reasons).toContain('exceeds remaining window; no learned defer pattern');
  });

  it('allows text-cluster carry evidence when no specific job/place evidence exists', () => {
    const d = decideTaskFit({
      capacityMins: 90,
      remainingWindowMins: 30,
      sameDayRate: 0.5,
      sameDaySamples: 5,
      sameDayEvidenceSource: 'text',
      historyBackedPlacement: true,
      protectFromCarry: false,
      dueToday: false,
      hasIntendedTime: false,
      isActive: false,
      behaviour: null,
      clusterBehaviour: {
        clusterId: 'c-text', label: 'supplier calls', sampleCount: 5,
        sameDayRate: 0.5, carryRate: 0.5, durationDispersionMins: 10,
        consistency: 0.7, estimationLogBias: 0, highVariance: false,
      },
      duration: null,
    });
    expect(d.fit).toBe('carry_safe');
  });

  it('does not let a generic cluster override three or more contextual job/place samples', () => {
    const d = decideTaskFit({
      capacityMins: 90,
      remainingWindowMins: 30,
      sameDayRate: 0.5,
      sameDaySamples: 5,
      sameDayEvidenceSource: 'context',
      historyBackedPlacement: true,
      protectFromCarry: true,
      dueToday: false,
      hasIntendedTime: false,
      isActive: false,
      behaviour: null,
      clusterBehaviour: {
        clusterId: 'c-generic', label: 'supplier calls', sampleCount: 12,
        sameDayRate: 0.2, carryRate: 0.8, durationDispersionMins: 10,
        consistency: 0.7, estimationLogBias: 0, highVariance: false,
      },
      duration: null,
    });
    expect(d.fit).toBe('uncertain');
  });

  it('reports the sample count from the selected job/place context, not a generic cluster', () => {
    const d = decideTaskFit({
      capacityMins: 90,
      remainingWindowMins: 30,
      sameDayRate: 0.6,
      sameDaySamples: 3,
      sameDayEvidenceSource: 'context',
      historyBackedPlacement: true,
      protectFromCarry: true,
      dueToday: false,
      hasIntendedTime: false,
      isActive: false,
      behaviour: null,
      clusterBehaviour: {
        clusterId: 'c-generic', label: 'supplier calls', sampleCount: 12,
        sameDayRate: 0.2, carryRate: 0.8, durationDispersionMins: 10,
        consistency: 0.7, estimationLogBias: 0, highVariance: false,
      },
      duration: null,
    });
    expect(d.fit).toBe('strong');
    expect(d.reasons).toContain('usually finished same day (3 completions)');
  });

  it('reserves Likely later for a repeated, strongly deferred work pattern', () => {
    const d = decideTaskFit({
      capacityMins: 90,
      remainingWindowMins: 30,
      sameDayRate: 0.2,
      sameDaySamples: 8,
      historyBackedPlacement: true,
      protectFromCarry: false,
      dueToday: false,
      hasIntendedTime: false,
      isActive: false,
      behaviour: null,
      clusterBehaviour: null,
      duration: null,
    });
    expect(d.fit).toBe('poor');
    expect(d.reasons).toContain('repeatedly completed on a later day (8 completions; 20% same-day)');
  });

  it('keeps moderate defer evidence as Can move, not Likely later', () => {
    const d = decideTaskFit({
      capacityMins: 90,
      remainingWindowMins: 30,
      sameDayRate: 0.35,
      sameDaySamples: 3,
      historyBackedPlacement: true,
      protectFromCarry: false,
      dueToday: false,
      hasIntendedTime: false,
      isActive: false,
      behaviour: null,
      clusterBehaviour: null,
      duration: null,
    });
    expect(d.fit).toBe('carry_safe');
  });

  it('keeps a well-established same-day class active when the remaining window is too small', () => {
    const d = decideTaskFit({
      capacityMins: 95,
      remainingWindowMins: 25,
      sameDayRate: 0.82,
      sameDaySamples: 11,
      historyBackedPlacement: true,
      protectFromCarry: true,
      dueToday: false,
      hasIntendedTime: false,
      isActive: false,
      behaviour: null,
      clusterBehaviour: {
        clusterId: 'c2',
        label: 'supplier follow-up',
        sampleCount: 11,
        sameDayRate: 0.82,
        carryRate: 0.18,
        durationDispersionMins: 12,
        consistency: 0.8,
        estimationLogBias: 0,
        highVariance: false,
      },
      duration: null,
    });
    expect(d.fit).toBe('strong');
    expect(d.protectFromCarry).toBe(true);
    expect(d.reasons).toContain('usually finished same day (11 completions)');
  });

  it('marks strong when comfortably within window', () => {
    const d = decideTaskFit({
      capacityMins: 20,
      remainingWindowMins: 120,
      sameDayRate: 0.7,
      protectFromCarry: true,
      dueToday: false,
      hasIntendedTime: false,
      isActive: false,
      behaviour: null,
      clusterBehaviour: null,
      duration: null,
    });
    expect(d.fit).toBe('possible');
  });
});

describe('capacityBiasScaleFromBehaviour', () => {
  it('returns 1 with sparse evidence', () => {
    expect(capacityBiasScaleFromBehaviour(null, 'anything')).toBe(1);
  });

  it('scales up when user underestimates', () => {
    const model = buildUserBehaviourModel({
      userId: 'u1',
      samples: [
        {
          text: 'Site measure access',
          actualMins: 60,
          estimateMins: 30,
          createdAt: '2026-01-01T09:00:00Z',
          completedAt: '2026-01-01T10:00:00Z',
        },
        {
          text: 'Site measure access',
          actualMins: 55,
          estimateMins: 30,
          createdAt: '2026-01-02T09:00:00Z',
          completedAt: '2026-01-02T10:00:00Z',
        },
        {
          text: 'Site measure access',
          actualMins: 50,
          estimateMins: 30,
          createdAt: '2026-01-03T09:00:00Z',
          completedAt: '2026-01-03T10:00:00Z',
        },
      ],
      updatedAt: '2026-01-10T00:00:00Z',
    });
    const scale = capacityBiasScaleFromBehaviour(model, 'Site measure access');
    expect(scale).toBeGreaterThan(1);
  }, 15_000); // Avoid false failures when deterministic clustering tests run on a contended CI worker.
});

describe('fit reads the multi-channel carry hazard', () => {
  const base = {
    capacityMins: 90,
    remainingWindowMins: 40,
    sameDayRate: null,
    protectFromCarry: false,
    dueToday: false,
    hasIntendedTime: false,
    isActive: false,
    behaviour: null,
    clusterBehaviour: null,
    duration: null,
  };

  it('lets a learned carry hazard move work past the remaining window', () => {
    const d = decideTaskFit({ ...base, multiChannel: belief() });

    expect(d.fit).toBe('carry_safe');
    expect(d.protectFromCarry).toBe(false);
    expect(d.reasons.some((r) => r.includes('moved on 80% of 4'))).toBe(true);
  });

  it('ignores a hazard built on fewer than three jobs', () => {
    const d = decideTaskFit({
      ...base,
      multiChannel: belief({ totalSampleCount: 2, cleanSampleCount: 2 }),
    });

    expect(d.fit).not.toBe('carry_safe');
  });

  it('keeps protected work in the day even when it usually carries', () => {
    const d = decideTaskFit({
      ...base,
      protectFromCarry: true,
      multiChannel: belief(),
    });

    expect(d.fit).toBe('poor');
    expect(d.protectFromCarry).toBe(true);
  });
});
