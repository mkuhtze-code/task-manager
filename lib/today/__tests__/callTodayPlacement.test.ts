import { describe, expect, it } from 'vitest';
import { interpretCapture } from '@/lib/capture/interpret';
import { commitCaptureProposals, type CaptureMeetingCreate } from '@/lib/capture/commit';
import { deriveTodayCapacity } from '@/lib/today/dayCapacity';
import { dayOnlyMeetingsForDay } from '@/lib/today/dayOnlyCommitments';
import type { Meeting } from '@/lib/taskTypes';

const TODAY = '2026-12-27';

async function captureMeeting(text: string, todayIso = TODAY): Promise<CaptureMeetingCreate> {
  const interpreted = interpretCapture({ text, source: 'text', todayIso });
  const created: CaptureMeetingCreate[] = [];
  const result = await commitCaptureProposals({
    rawText: text,
    proposals: interpreted.proposals.map((proposal) => ({
      ...proposal,
      selected: true,
      status: 'pending' as const,
    })),
    write: async () => {
      throw new Error('task writer must not run for a captured call');
    },
    createMeeting: async (meeting) => {
      created.push(meeting);
      return 'meeting-1';
    },
  });
  expect(result.completed).toBe(true);
  expect(created).toHaveLength(1);
  return created[0];
}

function meetingRow(overrides: Record<string, unknown>): Meeting {
  return {
    id: 'meeting-1',
    text: 'Call julian',
    kind: 'call',
    status: 'scheduled',
    duration_mins: 30,
    start_time: null,
    planned_date: null,
    source: 'manual',
    ...overrides,
  } as unknown as Meeting;
}

function capacity(now: Date, meetings: Meeting[]) {
  return deriveTodayCapacity({
    tasks: [],
    meetings,
    calendarEvents: [],
    now,
    workDays: [now.getDay()],
    workStart: '08:00',
    workEnd: '17:00',
  });
}

describe('captured calls land on Today', () => {
  it('keeps a stated day and time for a call on today', async () => {
    const meeting = await captureMeeting('call Julian today 2pm');
    expect(meeting).toMatchObject({
      text: 'Call Julian',
      kind: 'call',
      date: TODAY,
      time: '14:00',
    });

    const now = new Date(2026, 11, 27, 9, 0);
    const start = new Date(2026, 11, 27, 14, 0);
    const row = meetingRow({
      start_time: start.toISOString(),
      planned_date: null,
    });
    const result = capacity(now, [row]);

    expect(result.todayMeetings.map((item) => item.id)).toEqual(['meeting-1']);
    expect(result.availability.blockedMinutes).toBe(30);
    expect(result.taskCapacity).toBe(450);
  });

  it('does not put a timed call on a different day on Today', async () => {
    const meeting = await captureMeeting('call Julian tomorrow 2pm');
    expect(meeting).toMatchObject({
      text: 'Call Julian',
      kind: 'call',
      date: '2026-12-28',
      time: '14:00',
    });

    const todayNow = new Date(2026, 11, 27, 9, 0);
    const row = meetingRow({
      start_time: new Date(2026, 11, 28, 14, 0).toISOString(),
      planned_date: null,
    });
    const today = capacity(todayNow, [row]);
    expect(today.todayMeetings).toEqual([]);
    expect(today.availability.blockedMinutes).toBe(0);
    expect(today.taskCapacity).toBe(480);

    const otherDay = capacity(new Date(2026, 11, 28, 9, 0), [row]);
    expect(otherDay.todayMeetings.map((item) => item.id)).toEqual(['meeting-1']);
    expect(otherDay.availability.blockedMinutes).toBe(30);
    expect(otherDay.taskCapacity).toBe(450);
  });

  it('saves a call with a day but no time as day-only on that day', async () => {
    const meeting = await captureMeeting('call Julian tomorrow');
    expect(meeting).toMatchObject({
      text: 'Call Julian',
      kind: 'call',
      date: '2026-12-28',
      time: null,
    });

    const row = meetingRow({ planned_date: '2026-12-28' });
    expect(dayOnlyMeetingsForDay([row], TODAY)).toEqual([]);
    expect(dayOnlyMeetingsForDay([row], '2026-12-28')).toEqual([row]);

    const today = capacity(new Date(2026, 11, 27, 9, 0), [row]);
    expect(today.todayMeetings).toEqual([]);

    // Same capacity rule as an untimed day-only meeting: shown on its day,
    // not subtracted as fixed clock time.
    const onDay = capacity(new Date(2026, 11, 28, 9, 0), [row]);
    expect(onDay.todayMeetings.map((item) => item.id)).toEqual(['meeting-1']);
    expect(onDay.untimedManualMins).toBe(0);
    expect(onDay.taskCapacity).toBe(480);
  });

  it('keeps an undated call on Today as a no-fixed-time item and counts its duration flat', async () => {
    const meeting = await captureMeeting('call Julian');
    expect(meeting).toMatchObject({
      text: 'Call Julian',
      kind: 'call',
      date: null,
      time: null,
    });

    const row = meetingRow({});
    expect(dayOnlyMeetingsForDay([row], TODAY)).toEqual([row]);

    const result = capacity(new Date(2026, 11, 27, 9, 0), [row]);
    expect(result.todayMeetings.map((item) => item.id)).toEqual(['meeting-1']);
    expect(result.availability.blockedMinutes).toBe(0);
    expect(result.untimedManualMins).toBe(30);
    expect(result.taskCapacity).toBe(450);
  });

  it('removes an undated call from Today and shows it on the day it is moved to', () => {
    const undated = meetingRow({});
    expect(dayOnlyMeetingsForDay([undated], TODAY)).toEqual([undated]);

    const moved = meetingRow({ planned_date: '2026-12-28' });
    expect(dayOnlyMeetingsForDay([moved], TODAY)).toEqual([]);
    expect(dayOnlyMeetingsForDay([moved], '2026-12-28')).toEqual([moved]);

    const today = capacity(new Date(2026, 11, 27, 9, 0), [moved]);
    expect(today.todayMeetings).toEqual([]);
    expect(today.untimedManualMins).toBe(0);

    const tomorrow = capacity(new Date(2026, 11, 28, 9, 0), [moved]);
    expect(tomorrow.todayMeetings.map((item) => item.id)).toEqual(['meeting-1']);
  });

  it('does not show a call completed or cancelled in Meetings on Today', () => {
    expect(dayOnlyMeetingsForDay([meetingRow({ status: 'completed' })], TODAY)).toEqual([]);
    expect(dayOnlyMeetingsForDay([meetingRow({ status: 'cancelled' })], TODAY)).toEqual([]);
    expect(dayOnlyMeetingsForDay([meetingRow({ source: 'outlook' })], TODAY)).toEqual([]);
  });
});
