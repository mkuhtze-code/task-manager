import { describe, expect, it } from 'vitest';
import { processCpuInteraction, selectTodayContext, selectCalendarContext, buildUniversalContextSnapshot } from '../index';

describe('Dokkit CPU Phase 1', () => {
  it('preserves the existing explicit-schedule action path', () => {
    const result = processCpuInteraction({
      userId: 'cpu-test',
      input: {
        type: 'text',
        text: 'I need to drop off clips to 64 Grace James Road in Pukekohe at 4pm today',
      },
      context: {
        interface: 'capture',
        surface: 'today',
        todayDate: '2026-10-07',
        remainingMinsToday: 10,
        openTaskCount: 3,
        jobs: [],
        meetings: [],
      },
      dryRun: true,
    });

    expect(result.decision.outcome).toBe('ACT');
    expect(result.decision.action?.kind).toBe('create_task');
    expect(result.decision.action?.surfaceDate).toBe('2026-10-07');
    expect(result.decision.action?.locationText).toContain('Grace James Road');
    expect(result.decision.observations.some((o) => o.brain === 'thinking')).toBe(true);
    expect(result.context.interface).toBe('capture');
    expect(selectTodayContext(result.context)).toEqual({
      date: '2026-10-07',
      remainingMins: 10,
      openTaskCount: 3,
    });
    expect(result.context.user.id).toBe('cpu-test');
    expect(result.context.work.jobs.items).toEqual([]);
  });

  it('does not invent cross-surface relationships when workspace context is empty', () => {
    const result = processCpuInteraction({
      userId: 'cpu-test',
      input: {
        type: 'text',
        text: 'Check flight tickets',
      },
      context: {
        interface: 'today',
        surface: 'today',
        todayDate: '2026-10-07',
        jobs: [],
        meetings: [],
      },
      dryRun: true,
    });

    expect(result.decision.outcome).toBeDefined();
    expect(result.decision.relationships).toEqual([]);
    expect(selectCalendarContext(result.context)).toEqual({
      available: false,
      commitments: [],
    });
  });

  it('uses a supplied workspace snapshot as the authoritative bounded context', () => {
    const capturedAt = '2026-12-09T00:00:00.000Z';
    const contextSnapshot = buildUniversalContextSnapshot({
      userId: 'cpu-test',
      surface: 'travel',
      capturedAt,
      slices: {
        jobs: {
          items: [{ id: 'job-current', name: 'Current job' }],
          knownCount: 1,
          availability: 'available',
          provenance: { source: 'travel.jobs', capturedAt, completeness: 'complete' },
        },
        meetings: {
          items: [{ id: 'meeting-current', text: 'Current meeting' }],
          knownCount: 1,
          availability: 'available',
          provenance: { source: 'travel.meetings', capturedAt, completeness: 'complete' },
        },
        calendar: {
          items: [{ id: 'calendar-current', title: 'Supplier delivery', startAt: '2026-12-09T01:00:00.000Z' }],
          knownCount: 1,
          availability: 'available',
          provenance: { source: 'travel.calendar', capturedAt, completeness: 'complete' },
        },
        travel: {
          items: [{ tripId: 'trip-current', tripName: 'Current trip', remainingMins: 90 }],
          knownCount: 1,
          availability: 'available',
          provenance: { source: 'travel.trip', capturedAt, completeness: 'complete' },
        },
      },
    });

    const result = processCpuInteraction({
      userId: 'cpu-test',
      input: { type: 'text', text: 'Check the site access' },
      context: {
        interface: 'travel',
        surface: '2026-12-09',
        jobs: [{ id: 'legacy-job', name: 'Legacy job' }],
        meetings: [],
      },
      contextSnapshot,
      dryRun: true,
    });

    expect(result.context.snapshot).toBe(contextSnapshot);
    expect(result.context.work.jobs.items).toEqual([{ id: 'job-current', name: 'Current job' }]);
    expect(result.context.commitments.meetings.items).toEqual([{ id: 'meeting-current', text: 'Current meeting' }]);
    expect(result.context.movement.travel?.tripId).toBe('trip-current');
    expect(result.context.snapshot.slices.calendar.availability).toBe('available');
    expect(selectCalendarContext(result.context)).toEqual({
      available: true,
      commitments: [{ id: 'calendar-current', text: 'Supplier delivery', startAt: '2026-12-09T01:00:00.000Z' }],
    });
  });

  it('reconciles stored Task, Meeting and Travel links through the shared context graph', () => {
    const capturedAt = '2026-12-09T00:00:00.000Z';
    const contextSnapshot = buildUniversalContextSnapshot({
      userId: 'cpu-test',
      surface: 'today',
      capturedAt,
      slices: {
        tasks: {
          items: [{ id: 'task-linked', text: 'Prepare site pack', status: 'open', jobId: 'job-linked', locationText: 'Mellons Bay' }],
          knownCount: 1,
          availability: 'available',
          provenance: { source: 'today.tasks', capturedAt, completeness: 'complete' },
        },
        jobs: {
          items: [{ id: 'job-linked', name: 'Site Alpha' }],
          knownCount: 1,
          availability: 'available',
          provenance: { source: 'today.jobs', capturedAt, completeness: 'complete' },
        },
        meetings: {
          items: [{ id: 'meeting-linked', text: 'Site review', jobId: 'job-linked' }],
          knownCount: 1,
          availability: 'available',
          provenance: { source: 'today.meetings', capturedAt, completeness: 'complete' },
        },
        travel: {
          items: [{
            tripId: 'trip-linked',
            tripName: 'Site run',
            stops: [{ id: 'stop-linked', label: 'Site Alpha', jobId: 'job-linked' }],
          }],
          knownCount: 1,
          availability: 'available',
          provenance: { source: 'today.travel', capturedAt, completeness: 'complete' },
        },
      },
    });

    const result = processCpuInteraction({
      userId: 'cpu-test',
      input: { type: 'text', text: 'Check the site access' },
      context: {
        interface: 'today',
        surface: '2026-12-09',
        jobs: [],
        meetings: [],
      },
      contextSnapshot,
      dryRun: true,
    });

    expect(result.context.movement.location.knownLocations).toContain('Mellons Bay');
    expect(result.decision.relationships).toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceId: 'task-linked', targetId: 'job-linked', relation: 'belongs_to' }),
      expect.objectContaining({ sourceId: 'meeting-linked', targetId: 'job-linked', relation: 'associated_with' }),
      expect.objectContaining({ sourceId: 'stop-linked', targetId: 'job-linked', relation: 'associated_with' }),
    ]));
    expect(result.contributions.find((item) => item.brain === 'learning')?.observations)
      .toEqual(expect.arrayContaining([
        expect.objectContaining({ value: expect.stringContaining('workspace_evidence_events=') }),
      ]));
  });

  it('supports speech, Android and future Auto clients through the same façade', () => {
    const base = {
      userId: 'cpu-test',
      input: {
        type: 'speech_transcript' as const,
        text: 'Call John tomorrow',
        confidence: 'high' as const,
      },
      context: {
        interface: 'voice',
        todayDate: '2026-10-07',
        jobs: [],
        meetings: [],
      },
      dryRun: true,
    };

    const voice = processCpuInteraction(base);
    const auto = processCpuInteraction({
      ...base,
      context: { ...base.context, interface: 'android_auto' },
      cpu: { interface: 'android_auto' },
    });

    expect(voice.decision.outcome).toBe(auto.decision.outcome);
    expect(voice.decision.request.action).toBe(auto.decision.request.action);
    expect(auto.context.interface).toBe('android_auto');
  });
});
