import { describe, expect, it } from 'vitest';
import { processCpuInteraction } from '@/lib/cpu';
import { buildUniversalContextSnapshot } from '@/lib/cpu/context/contract';
import {
  buildOperationalReasoning,
  toWallClockDate,
} from '@/lib/intelligence/operationalReasoning';

const CAPTURED_AT = '2026-12-09T00:00:00.000Z';
const NOW = '2026-12-09T08:00:00.000Z';
const DAY = '2026-12-09';
const TIME_ZONE = 'UTC';

function snapshot(remainingMins = 90) {
  const provenance = (source: string) => ({ source, capturedAt: CAPTURED_AT, completeness: 'complete' as const });
  return buildUniversalContextSnapshot({
    userId: 'cpu-reasoning-test',
    surface: 'today',
    capturedAt: CAPTURED_AT,
    timeZone: TIME_ZONE,
    slices: {
      tasks: {
        items: [{
          id: 'task-1', text: 'Prepare site pack', status: 'open',
          intendedTime: '09:00', placementState: 'timed', timeRole: 'act',
          surfaceDate: DAY, estimateMins: remainingMins, remainingMins,
          durationKnown: true, jobId: 'job-1',
        }],
        availability: 'available',
        provenance: provenance('tasks'),
      },
      jobs: {
        items: [{ id: 'job-1', name: 'Riverside', locationText: '12 River Road', scheduledDate: DAY }],
        availability: 'available',
        provenance: provenance('jobs'),
      },
      meetings: {
        items: [{
          id: 'meeting-1', text: 'Client review',
          startAt: '2026-12-09T09:30:00.000Z', durationMins: 30,
          endAt: '2026-12-09T10:00:00.000Z', jobId: 'job-1',
        }],
        availability: 'available',
        provenance: provenance('meetings'),
      },
      calendar: { items: [], availability: 'available', provenance: provenance('calendar') },
      travel: { items: [], availability: 'available', provenance: provenance('travel') },
    },
  });
}

function cpuCycle(input: Parameters<typeof processCpuInteraction>[0]) {
  return processCpuInteraction(input);
}

function baseInput(overrides: Record<string, unknown> = {}) {
  return {
    userId: 'cpu-reasoning-test',
    input: { type: 'text' as const, text: 'Note the site pack' },
    context: {
      interface: 'today',
      surface: 'today',
      todayDate: DAY,
      remainingMinsToday: 480,
      openTaskCount: 1,
      jobs: [],
      meetings: [],
    },
    dryRun: true,
    ...overrides,
  };
}

describe('CPU operational reasoning with real V3 day inputs', () => {
  it('produces exactly the same reasoning object as the Claude/MCP day read', () => {
    const evidence = snapshot();
    const cpu = cpuCycle(baseInput({
      contextSnapshot: evidence,
      dayModel: {
        now: NOW,
        timeZone: TIME_ZONE,
        remainingWindowMins: 480,
        workEndMins: 960,
        history: [],
      },
    }));

    // The day read surface builds its result from the same snapshot and the
    // same day inputs. Equality here is the cross-surface claim.
    const dayRead = buildOperationalReasoning({
      snapshot: evidence,
      day: DAY,
      timeZone: TIME_ZONE,
      now: toWallClockDate(new Date(NOW), TIME_ZONE),
      remainingWindowMins: 480,
      workEndMins: 960,
      history: [],
      runtime: null,
    });

    expect(cpu.operationalReasoning).toEqual(dayRead);
    expect(cpu.operationalReasoning?.v3Day.supplied).toBe(true);
    expect(cpu.operationalReasoning?.v3Day.status).not.toBe('unavailable');
    expect(cpu.operationalReasoning?.consensus.status).toBe(dayRead.consensus.status);
  });

  it('reports the V3 inputs it actually used', () => {
    const cpu = cpuCycle(baseInput({
      contextSnapshot: snapshot(),
      dayModel: { now: NOW, timeZone: TIME_ZONE, remainingWindowMins: 480, workEndMins: 960 },
    }));
    const tasks = cpu.contributions.find((contribution) => contribution.brain === 'tasks');
    const text = tasks?.observations.map((observation) => observation.value).join('\n') ?? '';

    expect(text).toContain('v3_day_inputs=supplied;clock=supplied;window=supplied');
    expect(text).toContain('window_mins=480');
    expect(text).toContain('work_end_mins=960');
    expect(text).toContain('time_zone=UTC');
    expect(text).toContain(`v3_day=${cpu.operationalReasoning?.v3Day.status}`);
  });

  it('derives the remaining window from the interaction context when a surface gives none', () => {
    const cpu = cpuCycle(baseInput({
      contextSnapshot: snapshot(),
      dayModel: { now: NOW, timeZone: TIME_ZONE },
    }));
    const tasks = cpu.contributions.find((contribution) => contribution.brain === 'tasks');
    const text = tasks?.observations.map((observation) => observation.value).join('\n') ?? '';

    expect(text).toContain('v3_day_inputs=supplied');
    expect(text).toContain('window=derived_from_remaining_mins');
    expect(cpu.operationalReasoning?.v3Day.supplied).toBe(true);
  });

  it('keeps V3 unavailable, and the consensus incomplete, when no window exists', () => {
    const cpu = cpuCycle(baseInput({
      contextSnapshot: snapshot(),
      context: {
        interface: 'today',
        surface: 'today',
        todayDate: DAY,
        remainingMinsToday: null,
        openTaskCount: 1,
        jobs: [],
        meetings: [],
      },
      dayModel: { now: NOW, timeZone: TIME_ZONE },
    }));
    const text = cpu.contributions
      .find((contribution) => contribution.brain === 'tasks')
      ?.observations.map((observation) => observation.value).join('\n') ?? '';

    expect(text).toContain('v3_day_inputs=unavailable;clock=supplied;window=unavailable');
    expect(cpu.operationalReasoning?.v3Day.supplied).toBe(false);
    expect(cpu.operationalReasoning?.consensus.status).toBe('incomplete');
  });

  it('changes the reasoning when the evidence changes', () => {
    const light = cpuCycle(baseInput({
      contextSnapshot: snapshot(30),
      dayModel: { now: NOW, timeZone: TIME_ZONE, remainingWindowMins: 480, workEndMins: 960 },
    }));
    const heavy = cpuCycle(baseInput({
      contextSnapshot: snapshot(600),
      dayModel: { now: NOW, timeZone: TIME_ZONE, remainingWindowMins: 480, workEndMins: 960 },
    }));

    expect(light.operationalReasoning).not.toEqual(heavy.operationalReasoning);
    expect(heavy.operationalReasoning?.v3Day.overflowCount ?? 0).toBeGreaterThan(
      light.operationalReasoning?.v3Day.overflowCount ?? 0,
    );
  });
});
