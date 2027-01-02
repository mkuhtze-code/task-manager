import { describe, expect, it } from 'vitest';
import { computeWorkHabitReport, HABIT_REFERENCES } from '@/lib/analytics/workHabits';
import type { AnalyticsMeeting, AnalyticsTask } from '@/lib/analytics/computeAnalytics';

const NOW = '2026-12-26T12:00:00.000Z';
const TZ = 'UTC';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function addDays(ymd: string, delta: number): string {
  return new Date(Date.parse(`${ymd}T00:00:00.000Z`) + delta * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
}

type Seed = {
  id: string;
  completed: string;
  created?: string;
  planned?: string | null;
  estimate?: number;
  actual?: number | null;
  actualSource?: string | null;
  intendedTime?: string | null;
  source?: string | null;
};

function done(seed: Seed): AnalyticsTask {
  return {
    id: seed.id,
    text: `Task ${seed.id}`,
    status: 'done',
    source: seed.source ?? 'planned',
    estimate_mins: seed.estimate ?? 30,
    actual_mins: seed.actual ?? null,
    actual_source: seed.actual != null ? seed.actualSource ?? 'measured' : null,
    logged_mins: null,
    created_at: seed.created ?? `${seed.planned ?? seed.completed.slice(0, 10)}T08:00:00.000Z`,
    started_at: null,
    completed_at: seed.completed,
    surface_date: seed.planned === undefined ? seed.completed.slice(0, 10) : seed.planned,
    due_date: null,
    intended_time: seed.intendedTime ?? null,
    location_text: null,
    job_id: null,
    info: null,
  };
}

function open(id: string, createdYmd: string): AnalyticsTask {
  return {
    id,
    text: `Open ${id}`,
    status: 'pending',
    source: 'planned',
    estimate_mins: 20,
    actual_mins: null,
    logged_mins: null,
    created_at: `${createdYmd}T20:00:00.000Z`,
    started_at: null,
    completed_at: null,
    surface_date: null,
    due_date: null,
    intended_time: null,
    location_text: null,
    job_id: null,
    info: null,
  };
}

function richAccount(): { doneTasks: AnalyticsTask[]; openTasks: AnalyticsTask[]; meetings: AnalyticsMeeting[] } {
  const doneTasks: AnalyticsTask[] = [];

  // Ten normal weeks from 28 Sep: one slipped task, plus in the first five
  // weeks one on-time task with a planned start time that finishes late.
  const firstMonday = '2026-09-28';
  for (let week = 0; week < 10; week += 1) {
    const monday = addDays(firstMonday, week * 7);
    const wednesday = addDays(monday, 2);
    doneTasks.push(
      done({
        id: `w${week}-slip`,
        completed: `${wednesday}T09:00:00.000Z`,
        created: `${addDays(wednesday, -4)}T08:00:00.000Z`,
        planned: addDays(wednesday, -2),
        estimate: 30,
        actual: 60,
      })
    );
    if (week < 5) {
      doneTasks.push(
        done({
          id: `w${week}-timed`,
          completed: `${wednesday}T11:00:00.000Z`,
          created: `${wednesday}T08:00:00.000Z`,
          planned: wednesday,
          estimate: 30,
          actual: 30,
          intendedTime: '09:00',
        })
      );
    }
  }

  // Heavy week 7–13 Dec: eight finishes (mostly off-hours/weekend) and
  // three meeting days, one of them split into short gaps all day.
  const heavyDays = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-09'];
  heavyDays.forEach((ymd, index) => {
    const created = index === 7 ? `${ymd}T21:00:00.000Z` : `${addDays(ymd, -2)}T21:00:00.000Z`;
    doneTasks.push(
      done({
        id: `heavy-${index}`,
        completed: `${ymd}T${index === 5 || index === 6 ? '10' : '20'}:00:00.000Z`,
        created,
        planned: addDays(ymd, -2),
        estimate: 30,
        actual: index < 4 ? 45 : null,
      })
    );
  });

  const openTasks: AnalyticsTask[] = [
    open('o1', '2026-09-29'),
    open('o2', '2026-10-20'),
    open('o3', '2026-11-15'),
    open('o4', '2026-12-16'),
    open('o5', '2026-12-24'),
  ];

  const meetings: AnalyticsMeeting[] = [];
  // Dec 8: eight one-hour meetings with 15-minute gaps across 7:15am–5pm.
  for (let i = 0; i < 8; i += 1) {
    const startMin = 7 * 60 + 15 + i * 75;
    const hour = Math.floor(startMin / 60);
    const minute = startMin % 60;
    meetings.push({
      id: `m-${i}`,
      text: `Meeting ${i}`,
      duration_mins: 60,
      start_time: `2026-12-08T${pad(hour)}:${pad(minute)}:00.000Z`,
      status: 'completed',
      created_at: '2026-12-01T09:00:00.000Z',
      kind: 'meeting',
    });
  }
  meetings.push(
    {
      id: 'm-9a',
      text: 'Call one',
      duration_mins: 60,
      start_time: '2026-12-09T09:00:00.000Z',
      status: 'completed',
      created_at: '2026-12-01T09:00:00.000Z',
      kind: 'call',
    },
    {
      id: 'm-9b',
      text: 'Call two',
      duration_mins: 60,
      start_time: '2026-12-09T10:30:00.000Z',
      status: 'completed',
      created_at: '2026-12-01T09:00:00.000Z',
      kind: 'call',
    },
    {
      id: 'm-10',
      text: 'Site meeting',
      duration_mins: 60,
      start_time: '2026-12-10T09:00:00.000Z',
      status: 'completed',
      created_at: '2026-12-01T09:00:00.000Z',
      kind: 'meeting',
    }
  );

  return { doneTasks, openTasks, meetings };
}

describe('computeWorkHabitReport', () => {
  it('returns no findings and every category omitted for an empty account', () => {
    const report = computeWorkHabitReport({
      doneTasks: [],
      openTasks: [],
      meetings: [],
      predictions: [],
      now: NOW,
      timeZone: TZ,
      rangeDays: 30,
    });

    expect(report.findings).toEqual([]);
    expect(report.omitted.length).toBe(7);
    expect(report.references).toEqual([]);
    expect(report.methods.length).toBeGreaterThan(3);
    expect(report.coverage).toEqual({
      doneTasks: 0,
      createdTasks: 0,
      openTasks: 0,
      meetings: 0,
      activeDays: 0,
      zeroDays: 30,
      daysInRange: 30,
    });
  });

  it('leaves findings out and marks them too thin when data is sparse', () => {
    const report = computeWorkHabitReport({
      doneTasks: [
        done({
          id: 'one',
          completed: '2026-12-24T09:00:00.000Z',
          created: '2026-12-24T08:00:00.000Z',
          planned: '2026-12-24',
        }),
      ],
      openTasks: [],
      meetings: [],
      predictions: [],
      now: NOW,
      timeZone: TZ,
      rangeDays: 30,
    });

    expect(report.findings).toEqual([]);
    expect(report.omitted.map((item) => item.category)).toContain('planning');
    expect(report.omitted.map((item) => item.category)).toContain('estimating');
  });

  it('produces evidence-backed findings with real references, confidence, uncomfortable findings and concrete actions', () => {
    const account = richAccount();
    const report = computeWorkHabitReport({
      ...account,
      predictions: [],
      now: NOW,
      timeZone: TZ,
      rangeDays: 90,
    });

    const ids = report.findings.map((finding) => finding.id);
    expect(ids).toContain('load-spill');
    expect(ids).toContain('load-spike');
    expect(ids).toContain('plan-slip');
    expect(ids).toContain('backlog-stale');
    expect(ids).toContain('estimate-over');
    expect(ids).toContain('estimate-window');
    expect(ids).toContain('fragment-meetings');
    expect(ids).toContain('lag-capture');
    expect(ids).toContain('rhythm');

    const knownKeys = new Set(HABIT_REFERENCES.map((ref) => ref.key));
    const referencedKeys = new Set<string>();

    for (const finding of report.findings) {
      expect(finding.headline.length).toBeGreaterThan(5);
      expect(finding.dataShows).toMatch(/\d/);
      expect(finding.researchSays.length).toBeGreaterThan(20);
      expect(finding.citation).toMatch(/\(\d{4}\)/);
      expect(finding.tryThis.length).toBeGreaterThan(10);
      expect(['low', 'medium', 'high']).toContain(finding.confidence);
      expect(finding.confidenceReason).toMatch(/Based on \d+/);
      expect(finding.sampleSize).toBeGreaterThan(0);
      expect(finding.sourceKeys.length).toBeGreaterThan(0);
      for (const key of finding.sourceKeys) {
        expect(knownKeys.has(key)).toBe(true);
        referencedKeys.add(key);
      }
    }

    const combined = report.findings
      .map((finding) => `${finding.headline} ${finding.dataShows} ${finding.researchSays} ${finding.tryThis}`)
      .join(' ');
    expect(combined).not.toMatch(/disorder|adhd|autism|depression|anxiety|diagnos/i);

    // Every cited source appears in the full reference list.
    expect(report.references.length).toBe(referencedKeys.size);
    for (const reference of report.references) {
      expect(referencedKeys.has(reference.key)).toBe(true);
      expect(reference.text).toMatch(/\(\d{4}\)/);
    }

    const plan = report.findings.find((finding) => finding.id === 'plan-slip');
    expect(plan?.dataShows).toContain('18 of 23 planned tasks');
    expect(plan?.citation).toContain('Kahneman & Tversky (1979)');
    expect(plan?.dataShows).toContain('78%');
    expect(plan?.confidenceReason).toContain('over 90 days');

    const spill = report.findings.find((finding) => finding.id === 'load-spill');
    expect(spill?.category).toBe('load');
    expect(spill?.dataShows).toContain('outside 7am–6pm');

    const spike = report.findings.find((finding) => finding.id === 'load-spike');
    expect(spike?.dataShows).toContain('median of');

    const over = report.findings.find((finding) => finding.id === 'estimate-over');
    expect(over?.citation).toContain('Buehler, Griffin & Ross (1994)');
    expect(over?.confidence).toBe('high');

    const meetings = report.findings.find((finding) => finding.id === 'fragment-meetings');
    expect(meetings?.dataShows).toContain('days with meetings');
    expect(meetings?.citation).toContain('Leroy (2009)');

    const backlog = report.findings.find((finding) => finding.id === 'backlog-stale');
    expect(backlog?.dataShows).toContain('Oldest:');
    expect(backlog?.citation).toContain('Zeigarnik (1927)');

    // Methods explain missing signals plainly.
    const methodsText = report.methods.map((method) => method.detail).join(' ');
    expect(methodsText).toContain('number of times a task was rescheduled cannot be counted');
    expect(methodsText).toContain('total touches per day are not available');
    expect(methodsText).toContain('capture-to-start is only visible');
  });

  it('is deterministic and recomputes when the data changes', () => {
    const account = richAccount();
    const input = {
      ...account,
      predictions: [],
      now: NOW,
      timeZone: TZ,
      rangeDays: 90,
    };
    const first = computeWorkHabitReport(input);
    const second = computeWorkHabitReport(input);
    expect(second).toEqual(first);

    const changed = computeWorkHabitReport({
      ...input,
      doneTasks: [
        ...account.doneTasks,
        done({
          id: 'extra',
          completed: '2026-12-22T09:00:00.000Z',
          created: '2026-12-22T08:00:00.000Z',
          planned: '2026-12-22',
          estimate: 30,
          actual: 30,
        }),
      ],
    });
    expect(changed.coverage.doneTasks).toBe(first.coverage.doneTasks + 1);
    expect(changed.findings.find((finding) => finding.id === 'plan-slip')?.dataShows).not.toBe(
      first.findings.find((finding) => finding.id === 'plan-slip')?.dataShows
    );
  });
});
