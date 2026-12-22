import { describe, expect, it } from 'vitest';
import { buildDayLens, buildWeekLoads } from '@/lib/calendar/lens';
import { deriveTodayCapacity } from '@/lib/today/dayCapacity';
import type { Meeting } from '@/lib/taskTypes';

const DAY = '2026-03-02';
const WORK_START = 8 * 60;
const WORK_END = 16 * 60;

/** Local wall clock on the fixture day, which is what the lens reads. */
function at(hour: number, minute = 0): Date {
  return new Date(2026, 2, 2, hour, minute);
}

function event(
  id: string,
  startHour: number,
  startMinute: number,
  endHour: number,
  endMinute: number,
  extra: Record<string, unknown> = {}
) {
  return {
    id,
    title: id,
    start_at: at(startHour, startMinute).toISOString(),
    end_at: at(endHour, endMinute).toISOString(),
    all_day: false,
    location: null,
    status: 'confirmed',
    ...extra,
  };
}

function build(events: ReturnType<typeof event>[], meetings: Array<Record<string, unknown>> = []) {
  return buildDayLens({
    date: DAY,
    events,
    meetings: meetings as never,
    workStartMins: WORK_START,
    workEndMins: WORK_END,
  });
}

describe('Calendar lens — a day counts each block once', () => {
  it('counts a synced Outlook event once and keeps it read-only', () => {
    const lens = build([event('Supplier call', 10, 0, 11, 0)]);

    expect(lens.items).toHaveLength(1);
    expect(lens.items[0]).toMatchObject({
      origin: 'calendar',
      readOnly: true,
      href: null,
      minutes: 60,
    });
    expect(lens.blockedMins).toBe(60);
    expect(lens.availableMins).toBe(420);
    expect(lens.providerCount).toBe(1);
  });

  it('merges overlapping events so the workday is consumed once', () => {
    const lens = build([
      event('Supplier call', 10, 0, 11, 0),
      event('Bramble design review', 10, 30, 11, 30),
    ]);

    // 10:00–11:30 is 90 minutes, not 60 + 60.
    expect(lens.items).toHaveLength(2);
    expect(lens.blockedMins).toBe(90);
    expect(lens.availableMins).toBe(390);
  });

  it('keeps a meeting and an event at the same time, and counts the block once', () => {
    const lens = build(
      [event('Supplier call', 10, 0, 11, 0)],
      [
        {
          id: 'planning-call',
          text: 'Planning call',
          start_time: at(10, 0).toISOString(),
          duration_mins: 60,
          source: 'planned',
        },
      ]
    );

    expect(lens.items.map((item) => item.origin).sort()).toEqual(['calendar', 'dokkit']);
    expect(lens.items.find((item) => item.origin === 'dokkit')?.href).toBe(
      '/meetings/planning-call'
    );
    expect(lens.blockedMins).toBe(60);
  });

  it('leaves a legacy Outlook mirror row out beside the provider event', () => {
    const lens = build(
      [event('Supplier call', 10, 0, 11, 0)],
      [
        {
          id: 'legacy-outlook',
          text: 'Supplier call',
          start_time: at(10, 0).toISOString(),
          duration_mins: 60,
          source: 'outlook',
        },
      ]
    );

    expect(lens.items).toHaveLength(1);
    expect(lens.excludedMirrorCount).toBe(1);
    expect(lens.blockedMins).toBe(60);
  });

  it('excludes a mirror only on the day the mirror falls', () => {
    const lens = build([], [
      {
        id: 'legacy-tuesday',
        text: 'Tuesday call',
        start_time: new Date(2026, 2, 3, 10, 0).toISOString(),
        duration_mins: 60,
        source: 'outlook',
      },
    ]);

    // The lens reads a range of meetings; Monday must not claim Tuesday's row.
    expect(lens.excludedMirrorCount).toBe(0);
  });

  it('gives the same multi-day block a different key on each day', () => {
    const span = {
      id: 'two-day-visit',
      title: 'Two-day visit',
      start_at: new Date(2026, 2, 2, 15, 0).toISOString(),
      end_at: new Date(2026, 2, 3, 11, 0).toISOString(),
      all_day: false,
      location: null,
      status: 'confirmed',
    };
    const monday = build([span]);
    const tuesday = buildDayLens({
      date: '2026-03-03',
      events: [span],
      workStartMins: WORK_START,
      workEndMins: WORK_END,
    });

    expect(monday.items[0].key).not.toBe(tuesday.items[0].key);
    expect(monday.items[0].minutes).toBe(60);
    expect(tuesday.items[0].minutes).toBe(180);
  });

  it('keeps the stored provider link and per-day length for a block that crosses midnight', () => {
    const id = 'late-call';
    const late = {
      id,
      title: 'Late call',
      start_at: at(23, 0).toISOString(),
      end_at: new Date(2026, 2, 3, 1, 30).toISOString(),
      all_day: false,
      location: 'Bath',
      status: 'confirmed',
      source_url: 'https://calendar.google.com/calendar/event?eid=abc',
    };
    const monday = build([late]);
    const tuesday = buildDayLens({
      date: '2026-03-03',
      events: [late],
      workStartMins: WORK_START,
      workEndMins: WORK_END,
    });

    expect(monday.outsideItems[0].durationMins).toBe(60);
    expect(tuesday.outsideItems[0].durationMins).toBe(90);
    expect(monday.outsideItems[0].externalUrl).toBe('https://calendar.google.com/calendar/event?eid=abc');
    expect(monday.outsideItems[0].startAt.getDate()).toBe(2);
    expect(monday.outsideItems[0].endAt.getDate()).toBe(3);
  });

  it('carries people and the linked job from a Dokkit meeting', () => {
    const lens = build([], [
      {
        id: 'site-visit',
        text: 'Site visit',
        start_time: at(10, 0).toISOString(),
        duration_mins: 45,
        source: 'manual',
        kind: 'inspection',
        job_id: 'job-9',
        people: ['Sam', 'Alex'],
      },
    ]);

    expect(lens.items[0]).toMatchObject({
      people: ['Sam', 'Alex'],
      jobId: 'job-9',
      meetingKind: 'inspection',
    });
  });

  it('keeps an all-day event on each day it covers, with that day as its length', () => {
    const allDay = {
      id: 'two-day-closure',
      title: 'Site closed',
      start_at: at(0, 0).toISOString(),
      end_at: new Date(2026, 2, 4, 0, 0).toISOString(),
      all_day: true,
      location: null,
      status: 'confirmed',
    };
    const monday = build([allDay]);
    const tuesday = buildDayLens({
      date: '2026-03-03',
      events: [allDay],
      workStartMins: WORK_START,
      workEndMins: WORK_END,
    });

    expect(monday.items[0].allDay).toBe(true);
    expect(monday.items[0].durationMins).toBe(24 * 60);
    expect(tuesday.items[0].durationMins).toBe(24 * 60);
    expect(monday.items[0].key).not.toBe(tuesday.items[0].key);
  });

  it('drops a cancelled event from both the list and the capacity', () => {
    const lens = build([event('Old site meeting', 9, 0, 10, 0, { status: 'cancelled' })]);

    expect(lens.items).toHaveLength(0);
    expect(lens.blockedMins).toBe(0);
    expect(lens.availableMins).toBe(480);
  });

  it('keeps a tentative event listed and counted, and marks it tentative', () => {
    const lens = build([event('Hold for survey', 11, 0, 12, 0, { status: 'tentative' })]);

    expect(lens.items[0].status).toBe('tentative');
    expect(lens.blockedMins).toBe(60);
  });

  it('lists an event outside the workday without counting it', () => {
    const lens = build([event('Dentist', 18, 30, 19, 15)]);

    expect(lens.items).toHaveLength(0);
    expect(lens.outsideItems).toHaveLength(1);
    expect(lens.outsideItems[0].minutes).toBe(0);
    expect(lens.blockedMins).toBe(0);
    expect(lens.availableMins).toBe(480);
  });

  it('clips an event that runs past the end of the workday', () => {
    const lens = build([event('Site closing', 15, 30, 17, 0)]);

    expect(lens.items[0].minutes).toBe(30);
    expect(lens.items[0].durationMins).toBe(90);
    expect(lens.blockedMins).toBe(30);
  });

  it('an all-day event blocks the whole workday once', () => {
    const start = new Date(2026, 2, 2, 0, 0);
    const end = new Date(2026, 2, 3, 0, 0);
    const lens = build([
      {
        id: 'Public holiday',
        title: 'Public holiday',
        start_at: start.toISOString(),
        end_at: end.toISOString(),
        all_day: true,
        location: null,
        status: 'confirmed',
      },
    ]);

    expect(lens.blockedMins).toBe(480);
    expect(lens.availableMins).toBe(0);
  });

  it('reads a bare meeting time on the day being viewed', () => {
    const lens = build([], [
      {
        id: 'bare-time',
        text: 'Quote review',
        start_time: '13:00',
        duration_mins: 45,
        source: 'planned',
      },
    ]);

    expect(lens.items).toHaveLength(1);
    expect(lens.items[0].startAt.getHours()).toBe(13);
    expect(lens.blockedMins).toBe(45);
  });

  it('ignores a meeting on another day', () => {
    const lens = build([], [
      {
        id: 'tomorrow',
        text: 'Tomorrow',
        start_time: new Date(2026, 2, 3, 10, 0).toISOString(),
        duration_mins: 60,
        source: 'planned',
      },
    ]);

    expect(lens.items).toHaveLength(0);
    expect(lens.blockedMins).toBe(0);
  });
});

describe('Calendar lens and Today share one counted-once policy', () => {
  it('blocks the same minutes for the same commitments and workday', () => {
    const events = [
      event('Supplier call', 10, 0, 11, 0),
      event('Bramble design review', 10, 30, 11, 30, { status: 'tentative' }),
      event('Dentist', 18, 30, 19, 15),
      event('Old site meeting', 9, 0, 10, 0, { status: 'cancelled' }),
    ];
    const meetings = [
      {
        id: 'planning-call',
        text: 'Quote review',
        start_time: at(13, 0).toISOString(),
        duration_mins: 45,
        source: 'planned',
      },
      {
        id: 'legacy-outlook',
        text: 'Supplier call',
        start_time: at(10, 0).toISOString(),
        duration_mins: 60,
        source: 'outlook',
      },
    ];

    // Today reads from the start of the workday, so its horizon is the whole
    // workday — the same window the lens states for the day.
    const today = deriveTodayCapacity({
      tasks: [],
      meetings: meetings as unknown as Meeting[],
      calendarEvents: events,
      now: new Date(2026, 2, 2, 8, 0),
      workDays: [1],
      workStart: '08:00',
      workEnd: '16:00',
    });
    const lens = buildDayLens({
      date: DAY,
      events,
      meetings,
      workStartMins: WORK_START,
      workEndMins: WORK_END,
    });

    expect(lens.blockedMins).toBe(today.availability.blockedMinutes);
    expect(lens.availableMins).toBe(today.taskCapacity);
    expect(lens.blockedMins).toBe(135); // 10:00–11:30 merged, plus 13:00–13:45
    expect(lens.excludedMirrorCount).toBe(1);
  });
});

describe('Calendar lens — the week reads the same policy', () => {
  it('gives each day its own merged load', () => {
    const loads = buildWeekLoads({
      dates: ['2026-03-02', '2026-03-03', '2026-03-04'],
      events: [
        event('Monday call', 10, 0, 11, 0),
        event('Monday review', 10, 30, 11, 30),
        {
          ...event('Tuesday visit', 9, 0, 10, 0),
          start_at: new Date(2026, 2, 3, 9, 0).toISOString(),
          end_at: new Date(2026, 2, 3, 10, 0).toISOString(),
        },
      ],
      workStartMins: WORK_START,
      workEndMins: WORK_END,
    });

    expect(loads).toEqual([
      { date: '2026-03-02', blockedMins: 90, itemCount: 2 },
      { date: '2026-03-03', blockedMins: 60, itemCount: 1 },
      { date: '2026-03-04', blockedMins: 0, itemCount: 0 },
    ]);
  });
});
