import { describe, expect, it } from 'vitest';
import { buildDayLedgerContext } from '@/lib/dayLedger';
import type { LiveDayPlan } from '@/lib/thinking/v3/liveDay';

describe('read-only day ledger context', () => {
  it('gives external planners day truth without turning pack overflow into defer', () => {
    const plan = {
      now: new Date('2026-11-29T08:00:00.000Z'),
      availableMins: 90,
      remainingWorkMins: 240,
      plannedTaskMins: 60,
      status: 'overloaded',
      freeWindows: [
        { startMs: new Date('2026-11-29T09:00:00Z').getTime(), endMs: new Date('2026-11-29T10:00:00Z').getTime(), mins: 60 },
        { startMs: new Date('2026-11-29T11:00:00Z').getTime(), endMs: new Date('2026-11-29T11:30:00Z').getTime(), mins: 30 },
      ],
      pack: { overflowIds: ['same-day'] },
      byId: {
        'same-day': {
          fitLabel: 'Fits well',
          fit: 'strong',
          durationKnown: true,
          estimatedRemainingMins: 60,
          inWindow: false,
          projectedStartMs: null,
          projectedEndMs: null,
          reason: 'Usually finished same day (8 completions). No room left in the remaining free blocks.',
          behaviourReason: 'usually finished same day (8 completions)',
          geometryReason: 'No room left in the remaining free blocks.',
          preferredDayPart: 'afternoon',
        },
        waiting: {
          fitLabel: 'Not enough evidence',
          fit: 'unknown',
          durationKnown: false,
          estimatedRemainingMins: 0,
          inWindow: false,
          projectedStartMs: null,
          projectedEndMs: null,
          reason: 'Waiting for: when I next see James',
          behaviourReason: null,
          geometryReason: null,
          preferredDayPart: null,
        },
      },
    } as unknown as LiveDayPlan;
    const context = buildDayLedgerContext({
      day: '2026-11-29',
      timeZone: 'Pacific/Auckland',
      tasks: [
        { id: 'same-day', text: 'Call supplier', status: 'pending', estimate_mins: 60, surface_date: null, due_date: null, intended_time: null, time_role: 'act', job_id: 'job-1', location_text: 'Mellons Bay' },
        { id: 'waiting', text: 'Ask James', status: 'pending', estimate_mins: 0, surface_date: null, due_date: null, intended_time: null, time_role: 'conditional', job_id: null, location_text: null },
        { id: 'tomorrow', text: 'Future task', status: 'pending', estimate_mins: 30, surface_date: '2026-11-30', due_date: null, intended_time: null, time_role: 'act', job_id: null, location_text: null },
      ],
      plan,
      commitments: [{ id: 'meet-1', title: 'Site inspection', start_at: '2026-11-29T10:00:00', end_at: '2026-11-29T11:00:00', all_day: false, job_id: 'job-1', location_text: 'Mellons Bay' }],
      jobs: [{ id: 'job-1', name: 'Mellons Bay renovation' }],
      places: [{ id: 'place-1', name: 'Mellons Bay' }],
    });

    expect(context.authority).toBe('read_only');
    expect(context).toMatchObject({ day: '2026-11-29', timeZone: 'Pacific/Auckland', generatedAt: '2026-11-29T08:00:00.000Z' });
    expect(context.capacity).toMatchObject({ availableMins: 90, remainingWorkMins: 240, status: 'overloaded' });
    expect(context.capacity.freeWindows).toEqual([
      { startAt: '2026-11-29T09:00:00.000Z', endAt: '2026-11-29T10:00:00.000Z', minutes: 60 },
      { startAt: '2026-11-29T11:00:00.000Z', endAt: '2026-11-29T11:30:00.000Z', minutes: 30 },
    ]);
    expect(context.openWork.map((item) => item.id)).toEqual(['same-day', 'waiting']);
    expect(context.openWork[0]).toMatchObject({
      behaviouralDisposition: 'same_day',
      geometry: 'pack_overflow',
      jobId: 'job-1',
      jobName: 'Mellons Bay renovation',
      placeId: 'place-1',
      place: 'Mellons Bay',
      preferredDayPart: 'afternoon',
      behaviourReason: 'usually finished same day (8 completions)',
      geometryReason: 'No room left in the remaining free blocks.',
    });
    expect(context.commitments[0]).toMatchObject({ jobId: 'job-1', placeId: 'place-1', place: 'Mellons Bay' });
    expect(context.openWork[1].behaviouralDisposition).toBe('waiting');
    expect(context.writeContract).toEqual({
      reviewRequired: true,
      proposalShape: 'CaptureProposalItem[]',
      commitAuthority: 'commitCaptureProposals',
      autonomousMutation: false,
    });
  });
});
