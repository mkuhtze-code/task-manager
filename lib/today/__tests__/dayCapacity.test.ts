import { describe, expect, it } from 'vitest';
import { deriveActiveCommitments, deriveTodayCapacity, sumRemainingTaskDemand, type TodayCalendarEvent } from '@/lib/today/dayCapacity';
import type { Meeting, Task } from '@/lib/taskTypes';

function eventAt(now: Date, startHour: number, endHour: number, id = `event-${startHour}-${endHour}`): TodayCalendarEvent {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), startHour, 0);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), endHour, 0);
  return {
    id,
    title: 'Calendar commitment',
    start_at: start.toISOString(),
    end_at: end.toISOString(),
    all_day: false,
    location: null,
  };
}

function derive(now: Date, calendarEvents: TodayCalendarEvent[]) {
  return deriveTodayCapacity({
    tasks: [],
    meetings: [],
    calendarEvents,
    now,
    workDays: [now.getDay()],
    workStart: '08:00',
    workEnd: '17:00',
  });
}

describe('Today committed task demand', () => {
  it('counts all-day anchors and timed work while excluding conditional and completed work', () => {
    const tasks: Array<Pick<Task, 'status' | 'time_role'> & { estimate_mins: number }> = [
      { status: 'pending', time_role: 'event', estimate_mins: 480 },
      { status: 'pending', time_role: 'act', estimate_mins: 45 },
      { status: 'pending', time_role: 'conditional', estimate_mins: 30 },
      { status: 'done', time_role: 'act', estimate_mins: 90 },
    ];
    expect(sumRemainingTaskDemand(tasks, (task) => task.estimate_mins)).toBe(525);
  });

  it('counts a ready linked follow-up as demand and keeps a waiting one out', () => {
    const tasks: Array<Pick<Task, 'status' | 'time_role'> & { estimate_mins: number; depends_on_ready?: boolean }> = [
      { status: 'pending', time_role: 'act', estimate_mins: 45 },
      { status: 'pending', time_role: 'conditional', estimate_mins: 30, depends_on_ready: true },
      { status: 'pending', time_role: 'conditional', estimate_mins: 20, depends_on_ready: false },
    ];
    expect(sumRemainingTaskDemand(tasks, (task) => task.estimate_mins)).toBe(75);
  });

  it('excludes future-due unscheduled reminders from this day demand but includes explicitly surfaced work', () => {
    const tasks: Array<Pick<Task, 'status' | 'time_role' | 'due_date' | 'surface_date'> & { estimate_mins: number }> = [
      { status: 'pending', time_role: 'act', estimate_mins: 25, due_date: null, surface_date: null },
      { status: 'pending', time_role: 'act', estimate_mins: 30, due_date: '2026-12-07', surface_date: null },
      { status: 'pending', time_role: 'act', estimate_mins: 20, due_date: '2026-12-07', surface_date: '2026-12-02' },
    ];
    expect(sumRemainingTaskDemand(tasks, (task) => task.estimate_mins, '2026-12-02')).toBe(45);
  });
});

describe('Today capacity integration', () => {
  it('shows the remaining workday as available when there are no commitments', () => {
    const now = new Date(2026, 9, 15, 9, 0);
    const result = derive(now, []);

    expect(result.isWorkDay).toBe(true);
    expect(result.minutesLeftToday).toBe(480);
    expect(result.availability.availableMinutes).toBe(480);
    expect(result.taskCapacity).toBe(480);
  });


  it('projects a future workday from the saved work start and respects future surface dates', () => {
    const future = new Date(2026, 9, 16, 8, 0);
    const task = (id: string, surface_date: string | null) => ({
      id, text: id, status: 'pending', source: 'planned', estimate_mins: 60, logged_mins: 0,
      started_at: null, due_today: false, order_index: 0, created_at: '2026-10-01T00:00:00.000Z',
      due_date: null, surface_date, intended_time: null, location_text: null, lat: null, lng: null,
      requires_visit: null, drive_mins_to_next: 0, route_polyline: null, info: '', job_id: null,
      original_input: null, time_role: 'act', trigger_condition: null,
    }) as unknown as Task;

    const result = deriveTodayCapacity({
      tasks: [task('visible-carry', '2026-10-15'), task('not-yet-visible', '2026-10-17')],
      meetings: [],
      calendarEvents: [eventAt(future, 10, 11)],
      now: future,
      workDays: [future.getDay()],
      workStart: '08:00',
      workEnd: '17:00',
    });

    expect(result.visibleTasks.map((item) => item.id)).toEqual(['visible-carry']);
    expect(result.taskCapacity).toBe(480);
    expect(result.availability.blockedMinutes).toBe(60);
  });

  it('subtracts a calendar commitment from remaining capacity exactly once', () => {
    const now = new Date(2026, 9, 15, 9, 0);
    const result = derive(now, [eventAt(now, 10, 11)]);

    expect(result.minutesLeftToday).toBe(480);
    expect(result.availability.blockedMinutes).toBe(60);
    expect(result.availability.availableMinutes).toBe(420);
    expect(result.taskCapacity).toBe(420);
  });

  it('does not double-count overlapping calendar commitments', () => {
    const now = new Date(2026, 9, 15, 9, 0);
    const result = derive(now, [eventAt(now, 10, 11, 'event-a'), eventAt(now, 10, 12, 'event-b')]);

    expect(result.availability.blockedMinutes).toBe(120);
    expect(result.taskCapacity).toBe(360);
  });


  it('keeps a flight day at zero capacity before the effective arrival window begins', () => {
    const now = new Date(2026, 9, 15, 9, 0);
    const result = deriveTodayCapacity({
      tasks: [],
      meetings: [],
      calendarEvents: [],
      now,
      workDays: [now.getDay()],
      workStart: '13:45',
      workEnd: '16:00',
      clampToWorkStart: true,
    });

    expect(result.minutesLeftToday).toBe(135);
    expect(result.availability.availableMinutes).toBe(135);
    expect(result.taskCapacity).toBe(135);
  });

  it('shows a day-only meeting only on its day and does not subtract it as fixed time', () => {
    const now = new Date(2026, 9, 15, 9, 0);
    const dayOnly = { id: 'day-only', text: 'Call Sam', start_time: null, planned_date: '2026-10-15', duration_mins: 30, source: 'manual' } as unknown as Meeting;
    const tomorrow = { id: 'tomorrow', text: 'Call Sam', start_time: null, planned_date: '2026-10-16', duration_mins: 30, source: 'manual' } as unknown as Meeting;
    const result = deriveTodayCapacity({
      tasks: [], meetings: [dayOnly, tomorrow], calendarEvents: [], now,
      workDays: [now.getDay()], workStart: '08:00', workEnd: '17:00',
    });
    expect(result.todayMeetings.map((meeting) => meeting.id)).toEqual(['day-only']);
    expect(result.untimedManualMins).toBe(0);
    expect(result.taskCapacity).toBe(480);
  });

  it('subtracts untimed manual meetings but not duplicate Outlook rows', () => {
    const now = new Date(2026, 9, 15, 9, 0);
    const untimedMeeting = (id: string, source: 'manual' | 'outlook') =>
      ({
        id,
        text: id,
        start_time: null,
        duration_mins: 45,
        source,
      } as unknown as Meeting);

    const result = deriveTodayCapacity({
      tasks: [],
      meetings: [untimedMeeting('planning-call', 'manual'), untimedMeeting('outlook-copy', 'outlook')],
      calendarEvents: [],
      now,
      workDays: [now.getDay()],
      workStart: '08:00',
      workEnd: '17:00',
    });

    expect(result.untimedManualMins).toBe(45);
    expect(result.availability.availableMinutes).toBe(480);
    expect(result.taskCapacity).toBe(435);
  });
});


describe('Today commitment identity handoff', () => {
  it('retains the canonical Dokkit meeting ID for inline revision while provider events remain read-only', () => {
    const now = new Date('2026-12-05T08:00:00.000Z');
    const result = deriveActiveCommitments({
      now,
      jobs: [],
      todayMeetings: [{
        id: 'meeting-42',
        text: 'Site inspection',
        duration_mins: 60,
        start_time: '2026-12-05T10:00:00.000Z',
        source: 'manual',
        job_id: null,
        location_text: 'Riverside',
        kind: 'inspection',
        status: 'scheduled',
      } as Meeting],
      calendarEvents: [{
        id: 'provider-42',
        title: 'External event',
        start_at: '2026-12-05T11:00:00.000Z',
        end_at: '2026-12-05T11:30:00.000Z',
        all_day: false,
        location: null,
      }],
    });

    expect(result).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'meeting-meeting-42', recordId: 'meeting-42', href: '/meetings/meeting-42' }),
      expect.objectContaining({ id: 'event-provider-42', recordId: undefined, href: undefined }),
    ]));
  });
});
