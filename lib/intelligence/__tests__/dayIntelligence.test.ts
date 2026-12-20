import { describe, expect, it } from 'vitest';
import {
  buildWhatNext,
  parseRescheduleTarget,
  suggestReschedule,
  type WhatNextTask,
} from '@/lib/intelligence/dayIntelligence';

function dateAt(day: string, hour: number, minute = 0): Date {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date, hour, minute, 0, 0);
}

function task(overrides: Partial<WhatNextTask> = {}): WhatNextTask {
  return {
    id: 't1',
    text: 'Quote Henderson',
    status: 'pending',
    surface_date: '2026-12-14',
    due_date: null,
    intended_time: null,
    order_index: 0,
    time_role: 'act',
    estimate_mins: 30,
    logged_mins: 0,
    requires_visit: false,
    location_text: null,
    drive_mins_to_next: 0,
    job_id: null,
    ...overrides,
  };
}

const MON = '2026-12-14';
const TUE = '2026-12-15';
const WED = '2026-12-16';

describe('what-next day scenario table', () => {
  const scenarios: Array<{
    name: string;
    input: Parameters<typeof buildWhatNext>[0];
    expectNext: string | null;
    expectMessage: RegExp;
    expectHasSuggestion: boolean;
    expectConfident?: boolean;
  }> = [
    {
      name: 'empty day',
      input: { tasks: [], now: dateAt(MON, 9) },
      expectNext: null,
      expectMessage: /Nothing open right now\./,
      expectHasSuggestion: false,
    },
    {
      name: 'overloaded day says the window is full',
      input: {
        tasks: [task({ due_date: MON })],
        commitments: [{ start: dateAt(MON, 8), end: dateAt(MON, 16), title: 'All-day site work' }],
        now: dateAt(MON, 9),
      },
      expectNext: 't1',
      expectMessage: /Quote Henderson.*No free window today\./,
      expectHasSuggestion: true,
      expectConfident: false,
    },
    {
      name: 'travel day uses travel presence as busy',
      input: {
        tasks: [task({ due_date: MON, job_id: 'j1' })],
        commitments: [{ start: dateAt(MON, 8), end: dateAt(MON, 16), title: 'Riverside site day' }],
        now: dateAt(MON, 9),
        jobNameById: { j1: 'Riverside' },
      },
      expectNext: 't1',
      expectMessage: /Quote Henderson.*Job: Riverside.*No free window today\./,
      expectHasSuggestion: true,
      expectConfident: false,
    },
    {
      name: 'meeting-heavy day fits work before the next meeting',
      input: {
        tasks: [task({ due_date: MON })],
        commitments: [
          { start: dateAt(MON, 9), end: dateAt(MON, 10), title: 'Morning call' },
          { start: dateAt(MON, 10, 30), end: dateAt(MON, 11, 30), title: 'Supplier review' },
          { start: dateAt(MON, 13), end: dateAt(MON, 14), title: 'Site check' },
        ],
        now: dateAt(MON, 9),
      },
      expectNext: 't1',
      expectMessage: /Quote Henderson.*Fits before Supplier review 10:30\./,
      expectHasSuggestion: true,
    },
    {
      name: 'late evening stays quiet without saying nothing is planned',
      input: {
        tasks: [task({ due_date: MON })],
        commitments: [],
        now: dateAt(MON, 21),
      },
      expectNext: null,
      expectMessage: /Work time is over for today\./,
      expectHasSuggestion: false,
    },
    {
      name: 'non-workday keeps open work visible in the wording',
      input: {
        tasks: [task({ surface_date: '2026-12-20', due_date: '2026-12-20' })],
        commitments: [],
        now: dateAt('2026-12-20', 10),
      },
      expectNext: null,
      expectMessage: /Today is not a work day\./,
      expectHasSuggestion: false,
    },
    {
      name: 'vague date does not invent a day or a clock',
      input: {
        tasks: [task({ surface_date: null, due_date: null })],
        commitments: [],
        now: dateAt(MON, 9),
      },
      expectNext: 't1',
      expectMessage: /Quote Henderson.*No date set\./,
      expectHasSuggestion: true,
    },
  ];

  for (const scenario of scenarios) {
    it(scenario.name, () => {
      const result = buildWhatNext(scenario.input);
      expect(result.hasSuggestion).toBe(scenario.expectHasSuggestion);
      expect(result.taskId).toBe(scenario.expectNext);
      expect(result.message).toMatch(scenario.expectMessage);
      if (scenario.expectConfident !== undefined) expect(result.confident).toBe(scenario.expectConfident);
    });
  }

  it('vague date suggestion contains no invented date or minute count', () => {
    const result = buildWhatNext({
      tasks: [task({ surface_date: null, due_date: null })],
      now: dateAt(MON, 9),
    });
    expect(result.message).not.toMatch(/\d{1,2}:\d{2}/);
    expect(result.message).not.toMatch(/\b\d+\s*(?:min|minute|minutes|m)\b/i);
    expect(result.message).not.toMatch(/\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b/);
  });
});

describe('reschedule target uses the shared NZ date parser', () => {
  it.each([
    ['push to tomorrow', 'date', '2026-12-17'],
    ['move to next week', 'next_week', '2026-12-21'],
    ['move before the 20th', 'before_deadline', '2026-12-20'],
    ['after this job', 'after_job', null],
    ['move to next week some time', 'vague', null],
  ] as const)('%s', (phrase, kind, date) => {
    const target = parseRescheduleTarget(phrase, WED);
    expect(target.kind).toBe(kind);
    expect(target.date).toBe(date);
  });

  it('reads a named part of the day into a preferred window', () => {
    const morning = parseRescheduleTarget('push to tomorrow morning', WED);
    expect(morning.date).toBe('2026-12-17');
    expect(morning.preferredWindow).toMatchObject({ label: 'morning', startMins: 6 * 60, endMins: 12 * 60 });
    const afternoon = parseRescheduleTarget('move to tomorrow afternoon', WED);
    expect(afternoon.preferredWindow).toMatchObject({ label: 'afternoon', startMins: 12 * 60, endMins: 17 * 60 });
  });

  it('reads an explicit clock time', () => {
    const target = parseRescheduleTarget('move to tomorrow at 9am', WED);
    expect(target.date).toBe('2026-12-17');
    expect(target.preferredTime).toBe('09:00');
    expect(target.preferredWindow).toMatchObject({ label: 'exact', startMins: 9 * 60, endMins: 9 * 60 });
    const afternoonClock = parseRescheduleTarget('push to tomorrow at 2:30pm', WED);
    expect(afternoonClock.preferredTime).toBe('14:30');
  });
});

describe('reschedule scenario table', () => {
  it('push to tomorrow respects working hours and a morning meeting', () => {
    const result = suggestReschedule({
      task: { id: 't1', text: 'Quote Henderson', estimate_mins: 30, intended_time: null },
      phrase: 'push to tomorrow',
      now: dateAt(MON, 9),
      workStartMins: 8 * 60,
      workEndMins: 16 * 60,
      commitments: [{ start: dateAt(TUE, 8), end: dateAt(TUE, 9), title: 'Early call' }],
    });
    expect(result.ok).toBe(true);
    expect(result.proposedDate).toBe(TUE);
    expect(result.proposedTime).toBe('09:00');
    expect(result.clash).toBe(false);
    expect(result.message).toBe('Move to Tue 15 Dec at 09:00.');
    expect(result.ownerConfirms).toBe(true);
  });

  it('fixed work moved into a clash shows the clash and does not hide it', () => {
    const result = suggestReschedule({
      task: { id: 't1', text: 'Quote Henderson', estimate_mins: 30, intended_time: '10:00' },
      phrase: 'push to tomorrow',
      now: dateAt(MON, 9),
      commitments: [{ start: dateAt(TUE, 10), end: dateAt(TUE, 11), title: 'Site meeting' }],
    });
    expect(result.ok).toBe(false);
    expect(result.clash).toBe(true);
    expect(result.clashWith).toEqual(['Site meeting']);
    expect(result.proposedDate).toBe(TUE);
    expect(result.message).toContain('Clash on Tue 15 Dec');
    expect(result.message).toContain('Site meeting');
  });

  it('move to next week lands on the shared next-week date inside working hours', () => {
    const result = suggestReschedule({
      task: { id: 't1', text: 'Quote Henderson', estimate_mins: 45, intended_time: null },
      phrase: 'move to next week',
      now: dateAt(WED, 13),
      workDays: [1, 2, 3, 4, 5],
    });
    expect(result.ok).toBe(true);
    expect(result.targetKind).toBe('next_week');
    expect(result.proposedDate).toBe('2026-12-21');
    expect(result.proposedTime).toBe('08:00');
  });

  it('after this job starts when the job finishes on the same day', () => {
    const result = suggestReschedule({
      task: { id: 't1', text: 'Quote Henderson', estimate_mins: 30 },
      phrase: 'after this job',
      now: dateAt(MON, 9),
      workEndMins: 16 * 60,
      job: { id: 'j1', name: 'Riverside', endsAt: dateAt(MON, 15) },
    });
    expect(result.ok).toBe(true);
    expect(result.proposedDate).toBe(MON);
    expect(result.proposedTime).toBe('15:00');
    expect(result.message).toContain('after this job');
  });

  it('after a day-only job picks the next working day and invents no clock', () => {
    const result = suggestReschedule({
      task: { id: 't1', text: 'Quote Henderson', estimate_mins: 30 },
      phrase: 'after this job',
      now: dateAt(MON, 9),
      job: { id: 'j1', name: 'Riverside', date: MON },
    });
    expect(result.ok).toBe(true);
    expect(result.proposedDate).toBe(TUE);
    expect(result.proposedTime).toBe('08:00');
  });

  it('before the 20th finds a free slot before the deadline', () => {
    const result = suggestReschedule({
      task: { id: 't1', text: 'Quote Henderson', estimate_mins: 30 },
      phrase: 'move before the 20th',
      now: dateAt(WED, 9),
    });
    expect(result.ok).toBe(true);
    expect(result.targetKind).toBe('before_deadline');
    expect(result.proposedDate).toBe(WED);
    expect(result.proposedTime).toBe('09:00');
  });

  it('before the 20th stays quiet when every working day before it is full', () => {
    const result = suggestReschedule({
      task: { id: 't1', text: 'Quote Henderson', estimate_mins: 30 },
      phrase: 'move before the 20th',
      now: dateAt(WED, 9),
      commitments: [
        { start: dateAt('2026-12-16', 8), end: dateAt('2026-12-16', 16), title: 'All day 16th' },
        { start: dateAt('2026-12-17', 8), end: dateAt('2026-12-17', 16), title: 'All day 17th' },
        { start: dateAt('2026-12-18', 8), end: dateAt('2026-12-18', 16), title: 'All day 18th' },
      ],
    });
    expect(result.ok).toBe(false);
    expect(result.message).toBe('No free slot before Sun 20 Dec. Move the deadline or shorten the work.');
  });

  it('no free time on tomorrow names the blocks instead of moving into them', () => {
    const result = suggestReschedule({
      task: { id: 't1', text: 'Quote Henderson', estimate_mins: 60 },
      phrase: 'push to tomorrow',
      now: dateAt(MON, 9),
      commitments: [{ start: dateAt(TUE, 8), end: dateAt(TUE, 16), title: 'Training day' }],
    });
    expect(result.ok).toBe(false);
    expect(result.clash).toBe(true);
    expect(result.clashWith).toEqual(['Training day']);
    expect(result.message).toContain('Training day');
  });

  it('vague reschedule stays vague and asks for a day without inventing one', () => {
    const result = suggestReschedule({
      task: { id: 't1', text: 'Quote Henderson', estimate_mins: 30 },
      phrase: 'move to next week some time',
      now: dateAt(WED, 9),
    });
    expect(result.ok).toBe(false);
    expect(result.understood).toBe(false);
    expect(result.proposedDate).toBeNull();
    expect(result.message).toBe('No date picked. Say the day to move it.');
  });

  it('push to tomorrow morning uses the morning window and avoids earlier bookings', () => {
    const result = suggestReschedule({
      task: { id: 't1', text: 'Quote Henderson', estimate_mins: 30 },
      phrase: 'push to tomorrow morning',
      now: dateAt(MON, 9),
      workStartMins: 8 * 60,
      workEndMins: 16 * 60,
      commitments: [{ start: dateAt(TUE, 8), end: dateAt(TUE, 9), title: 'Early call' }],
    });
    expect(result.ok).toBe(true);
    expect(result.proposedDate).toBe(TUE);
    expect(result.proposedTime).toBe('09:00');
    expect(result.clash).toBe(false);
  });

  it('push to tomorrow afternoon skips a midday booking instead of ignoring the day plan', () => {
    const result = suggestReschedule({
      task: { id: 't1', text: 'Quote Henderson', estimate_mins: 45 },
      phrase: 'push to tomorrow afternoon',
      now: dateAt(MON, 9),
      workStartMins: 8 * 60,
      workEndMins: 16 * 60,
      commitments: [{ start: dateAt(TUE, 12), end: dateAt(TUE, 15), title: 'Site meeting' }],
    });
    expect(result.ok).toBe(true);
    expect(result.proposedDate).toBe(TUE);
    expect(result.proposedTime).toBe('15:00');
    expect(result.clash).toBe(false);
  });

  it('explicit clock time is respected and a clash is named', () => {
    const free = suggestReschedule({
      task: { id: 't1', text: 'Quote Henderson', estimate_mins: 30 },
      phrase: 'move to tomorrow at 9am',
      now: dateAt(MON, 9),
    });
    expect(free.ok).toBe(true);
    expect(free.proposedDate).toBe(TUE);
    expect(free.proposedTime).toBe('09:00');

    const clash = suggestReschedule({
      task: { id: 't1', text: 'Quote Henderson', estimate_mins: 30 },
      phrase: 'move to tomorrow at 9am',
      now: dateAt(MON, 9),
      commitments: [{ start: dateAt(TUE, 9), end: dateAt(TUE, 10), title: 'Supplier call' }],
    });
    expect(clash.ok).toBe(false);
    expect(clash.clash).toBe(true);
    expect(clash.clashWith).toEqual(['Supplier call']);
    expect(clash.proposedTime).toBe('09:00');
  });

  it('unknown estimate gives a date only, with no invented effort or clock', () => {
    const result = suggestReschedule({
      task: { id: 't1', text: 'Quote Henderson', estimate_mins: null },
      phrase: 'push to tomorrow',
      now: dateAt(MON, 9),
    });
    expect(result.ok).toBe(true);
    expect(result.proposedDate).toBe(TUE);
    expect(result.proposedTime).toBeNull();
    expect(result.confident).toBe(false);
    expect(result.message).not.toMatch(/minute|\b\d+\s*m\b|\d{1,2}:\d{2}/i);
  });
});
