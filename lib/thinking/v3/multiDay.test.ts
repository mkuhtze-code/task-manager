import { describe, expect, it } from 'vitest';
import type { Task } from '@/lib/taskTypes';
import { buildMultiDayAllocation } from './multiDay';

function task(id: string, estimate: number, order: number, extra: Partial<Task> = {}): Task {
  return {
    id,
    text: id,
    status: 'pending',
    source: 'planned',
    estimate_mins: estimate,
    logged_mins: 0,
    started_at: null,
    due_today: false,
    due_date: null,
    order_index: order,
    created_at: '2026-01-01T00:00:00.000Z',
    surface_date: null,
    intended_time: null,
    location_text: null,
    lat: null,
    lng: null,
    requires_visit: null,
    drive_mins_to_next: 0,
    route_polyline: null,
    info: '',
    job_id: null,
    original_input: null,
    ...extra,
  };
}

const start = new Date(2026, 11, 7, 7, 0, 0); // Monday, before work start

function allocate(tasks: Task[], options: Partial<Parameters<typeof buildMultiDayAllocation>[0]> = {}) {
  return buildMultiDayAllocation({
    startDate: '2026-12-07',
    now: start,
    horizonDays: 7,
    workDays: [1, 2, 3, 4, 5],
    workStart: '08:00',
    workEnd: '09:00',
    tasks,
    history: [],
    ...options,
  });
}

describe('buildMultiDayAllocation', () => {
  it('spreads flexible work across successive working days without duplicating tasks', () => {
    const tasks = [task('a', 45, 0), task('b', 45, 1), task('c', 45, 2)];
    const result = allocate(tasks);

    expect(result.assignments.a.date).toBe('2026-12-07');
    expect(result.assignments.b.date).toBe('2026-12-08');
    expect(result.assignments.c.date).toBe('2026-12-09');
    expect(result.days.flatMap((day) => day.taskIds)).toEqual(['a', 'b', 'c']);
    expect(new Set(result.days.flatMap((day) => day.taskIds)).size).toBe(3);
    expect(result.unallocatedIds).toEqual([]);
    expect(tasks.every((item) => item.surface_date === null && item.due_today === false)).toBe(true);
  });

  it('allocates only the explicit remaining effort after a partial Reality Check', () => {
    const partial = task('partial', 60, 0, { logged_mins: 35, surface_date: '2026-12-07' });
    const result = allocate([partial]);

    expect(result.assignments.partial.date).toBe('2026-12-07');
    expect(result.days[0].plan?.byId.partial?.estimatedRemainingMins).toBe(25);
    expect(result.days[0].taskIds).toContain('partial');
  });

  it('uses clean completion history to reconsider a future-day allocation', () => {
    const work = task('Install flashing', 30, 0);
    const dayInputs = [
      { date: '2026-12-07', reservedMins: 15 },
      { date: '2026-12-08' },
    ];
    const typedOnly = allocate([work], { days: dayInputs });
    const learned = allocate([work], {
      days: dayInputs,
      history: Array.from({ length: 8 }, () => ({
        text: 'Install flashing',
        actual_mins: 60,
      })),
    });

    expect(typedOnly.assignments['Install flashing'].date).toBe('2026-12-07');
    expect(learned.assignments['Install flashing'].date).toBe('2026-12-08');
    expect(learned.days[1].plan?.byId['Install flashing']?.estimatedRemainingMins).toBeGreaterThan(45);
  });

  it('uses available blocks more completely before assigning work to a later day', () => {
    const tasks = [
      task('small-a', 30, 0),
      task('small-b', 30, 1),
      task('large', 40, 2),
    ];
    const result = buildMultiDayAllocation({
      startDate: '2026-12-07',
      now: new Date(2026, 11, 7, 7, 0),
      horizonDays: 7,
      workDays: [1, 2, 3, 4, 5],
      workStart: '09:00',
      workEnd: '11:10',
      tasks,
      history: [],
      days: [{
        date: '2026-12-07',
        commitments: [
          { start: new Date(2026, 11, 7, 9, 40), end: new Date(2026, 11, 7, 10, 10) },
          { start: new Date(2026, 11, 7, 10, 40), end: new Date(2026, 11, 7, 11, 10) },
        ],
      }],
    });

    expect(new Set(result.days[0].taskIds)).toEqual(new Set(['small-a', 'large']));
    expect(result.assignments.large.date).toBe('2026-12-07');
    expect(result.days[0].plan?.nextTaskId).toBe('large');
    expect(result.assignments['small-a'].date).toBe('2026-12-07');
    expect(result.assignments['small-b'].date).toBe('2026-12-08');
    expect(result.unallocatedIds).toEqual([]);
  });

  it('does not allocate work on non-working days', () => {
    const tasks = [task('a', 45, 0), task('b', 45, 1)];
    const result = allocate(tasks, { horizonDays: 6 });

    expect(result.assignments.a.date).toBe('2026-12-07');
    expect(result.assignments.b.date).toBe('2026-12-08');
    expect(result.days.find((day) => day.date === '2026-12-12')?.isWorkDay).toBe(false);
  });

  it('honours future surface dates and future due-date visibility', () => {
    const tasks = [
      task('surface', 45, 0, { surface_date: '2026-12-09' }),
      task('due', 45, 1, { due_date: '2026-12-10' }),
    ];
    const result = allocate(tasks);

    expect(result.assignments.surface.date).toBe('2026-12-09');
    expect(result.assignments.due.date).toBe('2026-12-10');
    expect(result.days.find((day) => day.date === '2026-12-07')?.taskIds).toEqual([]);
  });

  it('accounts for real fixed commitments before allocating a day', () => {
    const result = allocate(
      [task('a', 45, 0)],
      {
        days: [{
          date: '2026-12-07',
          commitments: [{
            start: new Date(2026, 11, 7, 8, 0),
            end: new Date(2026, 11, 7, 8, 30),
          }],
        }],
      },
    );

    expect(result.assignments.a.date).toBe('2026-12-08');
    expect(result.days[0].availableMins).toBe(30);
  });

  it('reserves capacity-only travel and untimed-meeting time without fabricating a commitment', () => {
    const result = allocate([task('flex', 45, 0)], {
      days: [{ date: '2026-12-07', reservedMins: 30 }],
    });

    expect(result.days[0].availableMins).toBe(30);
    expect(result.assignments.flex.date).toBe('2026-12-08');
  });

  it('reserves capacity for untimed all-day work anchors without inventing a clock slot', () => {
    const anchor = task('site-day', 240, 0, { time_role: 'event' });
    const flexible = task('flex', 30, 1);
    const result = allocate([anchor, flexible]);

    expect(result.assignments['site-day']).toMatchObject({ date: '2026-12-07', fixed: true });
    expect(result.days[0].availableMins).toBe(0);
    expect(result.assignments.flex.date).toBe('2026-12-08');
    expect(result.assignments['site-day'].projectedStartMs).toBeNull();
  });

  it('keeps deadline clock times as due metadata rather than fixed work appointments', () => {
    const deadline = task('send quote', 30, 0, {
      time_role: 'deadline',
      intended_time: '17:00',
      due_date: '2026-12-07',
    });
    const result = allocate([deadline]);
    expect(result.assignments['send quote']).toMatchObject({ fixed: false });
    expect(result.assignments['send quote'].projectedStartMs).not.toBe(new Date(2026, 11, 7, 17, 0).getTime());
    expect(result.days[0].taskIds).toContain('send quote');
  });

  it('does not reserve a future block for a non-deadline clock whose due date has expired', () => {
    const expiredClock = task('old timed task', 30, 0, {
      intended_time: '17:00',
      due_date: '2026-12-03',
    });
    const result = allocate([expiredClock]);

    expect(result.assignments['old timed task']).toMatchObject({ fixed: false });
    expect(result.assignments['old timed task'].projectedStartMs).not.toBe(new Date(2026, 11, 7, 17, 0).getTime());
    expect(result.days[0].taskIds).toContain('old timed task');
    expect(result.days[0].availableMins).toBe(60);
  });

  it('does not project an expired deadline clock as a future fixed placement', () => {
    const expired = task('email Priya', 30, 0, {
      time_role: 'deadline',
      intended_time: '17:00',
      due_date: '2026-12-03',
    });
    const result = allocate([expired]);
    expect(result.assignments['email Priya']).toMatchObject({ fixed: false });
    expect(result.assignments['email Priya'].projectedStartMs).not.toBe(new Date(2026, 11, 7, 17, 0).getTime());
    expect(result.days[0].taskIds).toContain('email Priya');
  });

  it('protects the remaining work window for a timed event with unknown duration', () => {
    const event = task('Christmas party', 0, 0, {
      time_role: 'event',
      intended_time: '14:00',
    });
    const flexible = task('flexible work', 240, 1);
    const result = allocate([event, flexible], {
      workStart: '08:00',
      workEnd: '16:00',
    });

    expect(result.assignments['Christmas party']).toMatchObject({
      date: '2026-12-07',
      fixed: true,
      reason: expect.stringContaining('duration is unknown'),
    });
    expect(result.days[0].availableMins).toBe(360);
    expect(result.assignments['flexible work'].date).toBe('2026-12-07');
    expect(result.assignments['flexible work'].projectedEndMs).toBeLessThanOrEqual(new Date(2026, 11, 7, 14, 0).getTime());
  });

  it('keeps explicitly clocked work fixed and reserves its interval', () => {
    const fixed = task('fixed', 30, 0, { intended_time: '08:00' });
    const flexible = task('flex', 45, 1);
    const result = allocate([fixed, flexible]);

    expect(result.assignments.fixed).toMatchObject({ date: '2026-12-07', fixed: true });
    expect(result.assignments.flex.date).toBe('2026-12-08');
    expect(result.days[0].availableMins).toBe(30);
  });

  it('does not move active work or allocate conditional work', () => {
    const active = task('active', 60, 0, { status: 'active' });
    const conditional = task('conditional', 30, 1, {
      time_role: 'conditional',
      trigger_condition: 'when I next see James',
    });
    const result = allocate([active, conditional]);

    expect(result.assignments.active).toBeUndefined();
    expect(result.unallocatedIds).toContain('active');
    expect(result.unallocatedReasons.active).toContain('Active work stays');
    expect(result.assignments.conditional).toBeUndefined();
    expect(result.unallocatedIds).not.toContain('conditional');
    expect(result.unallocatedReasons.conditional).toContain('Waiting for');
  });

  it('keeps tasks outside the bounded horizon visible as unallocated exceptions', () => {
    const result = allocate(
      [task('later', 30, 0, { surface_date: '2027-01-15' })],
      { horizonDays: 7 },
    );

    expect(result.assignments.later).toBeUndefined();
    expect(result.unallocatedIds).toContain('later');
    expect(result.unallocatedReasons.later).toContain('beyond the current planning horizon');
  });

  it('marks exhausted horizon work as an exception instead of a defer suggestion', () => {
    const result = allocate([task('too-large', 90, 0)]);
    const firstDay = result.days[0];

    expect(result.unallocatedIds).toContain('too-large');
    expect(firstDay.plan?.byId['too-large']?.fit).toBe('unknown');
    expect(firstDay.plan?.byId['too-large']?.reason).toContain('Needs about 90m uninterrupted');
    expect(firstDay.plan?.sequence.carryIds).not.toContain('too-large');
  });

  it('withholds future assignments when future commitments could not be verified', () => {
    const result = allocate([task('work', 90, 0)], {
      days: Array.from({ length: 7 }, (_, index) => ({
        date: ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'][index],
        ...(index > 0 ? { unavailableReason: 'Future calendar and Travel commitments could not be verified.' } : {}),
      })),
    });

    expect(result.assignments.work).toBeUndefined();
    expect(result.unallocatedIds).toContain('work');
    expect(result.unallocatedReasons.work).toContain('Placement withheld');
  });

  it('uses the current time for the first day and never allocates into elapsed time', () => {
    const late = new Date(2026, 11, 7, 8, 45);
    const result = allocate([task('a', 30, 0)], { now: late });

    expect(result.assignments.a.date).toBe('2026-12-08');
    expect(result.days[0].availableMins).toBe(15);
  });

  it('keeps work anchored to today visible as an exception instead of moving it to a later day', () => {
    const tasks = [
      task('fits', 45, 0, { surface_date: '2026-12-07' }),
      task('overflow', 45, 1, { surface_date: '2026-12-07' }),
    ];
    const result = allocate(tasks);

    expect(result.assignments.fits.date).toBe('2026-12-07');
    expect(result.assignments.overflow).toBeUndefined();
    expect(result.unallocatedIds).toContain('overflow');
    expect(result.days[0].plan?.byId.overflow?.fit).toBe('unknown');
    expect(result.days[1].taskIds).not.toContain('overflow');
  });
});
