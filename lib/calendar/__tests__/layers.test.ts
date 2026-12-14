import { describe, expect, it } from 'vitest';
import { buildDayLens } from '@/lib/calendar/lens';
import { buildCalendarFit, findDayClashes, partialNote } from '@/lib/calendar/layers';

const DAY = '2026-03-04';

function at(hour: number, minute = 0): Date {
  return new Date(2026, 2, 4, hour, minute);
}

function event(
  id: string,
  startHour: number,
  startMinute: number,
  endHour: number,
  endMinute: number
) {
  return {
    id,
    title: id,
    start_at: at(startHour, startMinute).toISOString(),
    end_at: at(endHour, endMinute).toISOString(),
    all_day: false,
    location: null,
    status: 'confirmed',
  };
}

function lens(input: {
  events?: ReturnType<typeof event>[];
  meetings?: Array<Record<string, unknown>>;
  tasks?: Array<Record<string, unknown>>;
  jobs?: Array<Record<string, unknown>>;
}) {
  return buildDayLens({
    date: DAY,
    events: input.events ?? [],
    meetings: (input.meetings ?? []) as never,
    tasks: (input.tasks ?? []) as never,
    jobs: (input.jobs ?? []) as never,
    workStartMins: 8 * 60,
    workEndMins: 16 * 60,
  });
}

const EXAMPLE = {
  events: [event('Fitting', 13, 30, 14, 30)],
  meetings: [
    {
      id: 'board-review',
      text: 'Board review',
      start_time: at(9, 0).toISOString(),
      duration_mins: 240,
      source: 'planned',
    },
  ],
  tasks: [
    {
      id: 'delivery',
      text: 'Delivery',
      surface_date: DAY,
      intended_time: '14:00',
      estimate_mins: 30,
      status: 'pending',
    },
  ],
  jobs: [
    {
      id: 'gate-3',
      name: 'Delivery · Gate 3',
      client: 'Ashworth',
      scheduled_date: DAY,
    },
  ],
};

describe('Calendar layers — each layer keeps its own form', () => {
  it('draws a task as a marker, a job as a band and external as read-only', () => {
    const day = lens(EXAMPLE);

    const delivery = day.items.find((item) => item.title === 'Delivery');
    expect(delivery).toMatchObject({
      layer: 'tasks',
      kind: 'marker',
      allDay: false,
      readOnly: false,
      minutes: 0,
      estimateMins: 30,
      href: '/today',
    });
    expect(delivery?.startAt.getHours()).toBe(14);

    const job = day.items.find((item) => item.layer === 'jobs');
    expect(job).toMatchObject({
      kind: 'band',
      allDay: true,
      href: '/jobs/gate-3',
      minutes: 0,
    });

    const external = day.items.find((item) => item.title === 'Fitting');
    expect(external).toMatchObject({ layer: 'external', readOnly: true, kind: 'block' });
  });

  it('keeps task and job minutes out of the counted hours', () => {
    const day = lens(EXAMPLE);

    // Four hours of board review plus one hour of fitting. The marker and the
    // date band add commitments, not time.
    expect(day.blockedMins).toBe(300);
    expect(day.items.filter((item) => item.minutes === 0)).toHaveLength(2);
  });

  it('places a task with no time in the all-day row, not at a guessed hour', () => {
    const day = lens({
      tasks: [
        {
          id: 'paperwork',
          text: 'Sign off paperwork',
          surface_date: DAY,
          intended_time: null,
          status: 'pending',
        },
      ],
    });

    expect(day.items[0]).toMatchObject({ kind: 'marker', allDay: true, minutes: 0 });
  });

  it('leaves a conditional task off the drawing until its trigger is ready', () => {
    const day = lens({
      tasks: [
        {
          id: 'conditional',
          text: 'Only if the parts arrive',
          surface_date: DAY,
          intended_time: '11:00',
          time_role: 'conditional',
          status: 'pending',
        },
      ],
    });

    expect(day.items).toHaveLength(0);
  });
});

describe('Calendar fit — hidden layers still count', () => {
  it('finds the 30 minute clash between the fitting and the delivery marker', () => {
    const day = lens(EXAMPLE);
    const fit = buildCalendarFit([
      {
        date: DAY,
        blockedMins: day.blockedMins,
        items: [...day.items, ...day.outsideItems],
      },
    ]);

    expect(fit.counts).toEqual({ tasks: 1, meetings: 1, jobs: 1, external: 1 });
    expect(fit.commitmentCount).toBe(4);
    expect(fit.clashes).toHaveLength(1);
    expect(fit.clashes[0]).toMatchObject({ minutes: 30 });
    expect(fit.clashes[0].summary).toContain('Fitting');
    expect(fit.clashes[0].summary).toContain('Delivery');
  });

  it('keeps the count and the clash when a layer is not drawn', () => {
    const day = lens(EXAMPLE);
    const allItems = [...day.items, ...day.outsideItems];
    const fit = buildCalendarFit([{ date: DAY, blockedMins: day.blockedMins, items: allItems }]);
    const drawn = allItems.filter((item) => item.layer !== 'tasks');

    // The drawing lost the marker. The fit read is built from the full row,
    // so its numbers and clash do not move.
    expect(drawn.some((item) => item.layer === 'tasks')).toBe(false);
    expect(fit.counts.tasks).toBe(1);
    expect(fit.commitmentCount).toBe(4);
    expect(fit.clashes).toHaveLength(1);
  });

  it('counts two overlapping blocks once as a clash, not as double hours', () => {
    const day = lens({
      events: [event('Supplier call', 10, 0, 11, 0), event('Design review', 10, 30, 11, 30)],
    });
    const fit = buildCalendarFit([
      {
        date: DAY,
        blockedMins: day.blockedMins,
        items: [...day.items, ...day.outsideItems],
      },
    ]);

    expect(fit.blockedMins).toBe(90);
    expect(fit.clashes).toHaveLength(1);
    expect(fit.clashes[0].minutes).toBe(30);
  });

  it('names a failed layer instead of reading it as empty', () => {
    // A failed read has no rows. The fit must not present that as a full,
    // clean period: it names the layer it could not count.
    const fit = buildCalendarFit([], ['tasks']);

    expect(fit.unavailable).toEqual(['tasks']);
    expect(partialNote(fit)).toBe('Tasks did not load');
    expect(partialNote(buildCalendarFit([], ['tasks', 'jobs']))).toBe('Tasks and Jobs did not load');
    expect(partialNote(buildCalendarFit([]))).toBeNull();
  });

  it('does not flag a task at the exact end of a block', () => {
    const day = lens({
      meetings: [
        {
          id: 'review',
          text: 'Review',
          start_time: at(13, 0).toISOString(),
          duration_mins: 60,
          source: 'planned',
        },
      ],
      tasks: [
        {
          id: 'after',
          text: 'After review',
          surface_date: DAY,
          intended_time: '14:00',
          status: 'pending',
        },
      ],
    });

    expect(
      findDayClashes([...day.items, ...day.outsideItems], DAY)
    ).toHaveLength(0);
  });
});
