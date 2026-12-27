import { describe, expect, it } from 'vitest';
import {
  computeAnalytics,
  type AnalyticsJob,
  type AnalyticsMeeting,
  type AnalyticsPrediction,
  type AnalyticsTask,
  type ComputeAnalyticsInput,
} from '@/lib/analytics/computeAnalytics';

const NOW = '2026-12-26T12:00:00.000Z';
const TZ = 'UTC';

const JOB_ROOF = 'job-roof';
const JOB_BATH = 'job-bath';
const JOB_EXT = 'job-ext';

const JOBS: AnalyticsJob[] = [
  { id: JOB_ROOF, name: 'Ashworth roof', client: 'Ashworth', location_text: 'Matakana' },
  { id: JOB_BATH, name: 'Bramble bathroom', client: 'Bramble', location_text: 'Bath' },
  { id: JOB_EXT, name: 'Holloway extension', client: 'Holloway', location_text: 'Keynsham' },
];

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function addDaysYmd(ymd: string, delta: number): string {
  return new Date(Date.parse(`${ymd}T00:00:00.000Z`) + delta * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
}

type TaskSeed = {
  id: string;
  text: string;
  completed: string;
  surface?: string | null;
  due?: string | null;
  estimate?: number | null;
  actual?: number | null;
  job?: string | null;
  location?: string | null;
  source?: string | null;
  status?: string;
  created?: string;
};

function finished(seed: TaskSeed): AnalyticsTask {
  return {
    id: seed.id,
    text: seed.text,
    status: 'done',
    source: seed.source ?? 'planned',
    estimate_mins: seed.estimate ?? null,
    actual_mins: seed.actual ?? null,
    actual_source: seed.actual != null ? 'timer' : null,
    logged_mins: null,
    created_at: seed.created ?? `${(seed.surface ?? seed.completed.slice(0, 10))}T06:00:00.000Z`,
    started_at: null,
    completed_at: seed.completed,
    surface_date: seed.surface ?? null,
    due_date: seed.due ?? null,
    intended_time: null,
    location_text: seed.location ?? null,
    job_id: seed.job ?? null,
    info: null,
  };
}

/**
 * Account shape close to the owner's:
 * - 325 finished tasks, mostly untimed, some timed
 * - 365 days of history (300 older filler tasks + 25 in the last 90 days)
 * - jobs, places, clients, open tasks and meetings
 */
function ownerAccount(): Omit<ComputeAnalyticsInput, 'rangeDays' | 'kindFilter'> {
  const siteSeeds: TaskSeed[] = [
    { id: 'sv1', completed: '2026-12-01T09:10:00.000Z', surface: '2026-12-01', actual: 120 },
    { id: 'sv2', completed: '2026-12-08T10:15:00.000Z', surface: '2026-12-07', actual: 120 },
    { id: 'sv3', completed: '2026-12-15T08:30:00.000Z', surface: '2026-12-15', actual: 130 },
    { id: 'sv4', completed: '2026-12-20T09:00:00.000Z', surface: '2026-12-17', actual: 110 },
    { id: 'sv5', completed: '2026-12-21T14:00:00.000Z', surface: '2026-12-21' },
    { id: 'sv6', completed: '2026-12-22T11:00:00.000Z', surface: '2026-12-20' },
  ];
  const site = siteSeeds.map((seed) =>
    finished({ ...seed, text: 'Site visit at Matakana', job: JOB_ROOF, estimate: 45 })
  );

  const draftSeeds: TaskSeed[] = [
    { id: 'd1', completed: '2026-12-02T08:00:00.000Z', surface: '2026-12-02' },
    { id: 'd2', completed: '2026-12-03T09:00:00.000Z', surface: '2026-12-03' },
    { id: 'd3', completed: '2026-12-04T09:30:00.000Z', surface: '2026-12-04' },
    { id: 'd4', completed: '2026-12-05T08:15:00.000Z', surface: '2026-12-04' },
    { id: 'd5', completed: '2026-12-09T09:00:00.000Z', surface: '2026-12-09' },
    { id: 'd6', completed: '2026-12-10T10:00:00.000Z', surface: '2026-12-08' },
    { id: 'd7', completed: '2026-12-11T11:00:00.000Z', surface: '2026-12-07' },
    { id: 'd8', completed: '2026-12-16T10:30:00.000Z', surface: '2026-12-11' },
  ];
  const draft = draftSeeds.map((seed) =>
    finished({ ...seed, text: 'Draft quote for Holloway', job: JOB_EXT, estimate: 30 })
  );

  const materialSeeds: TaskSeed[] = [
    { id: 'm1', completed: '2026-12-06T08:00:00.000Z', surface: '2026-12-06' },
    { id: 'm2', completed: '2026-12-07T09:00:00.000Z', surface: '2026-12-07', actual: 20 },
    { id: 'm3', completed: '2026-12-12T07:30:00.000Z', surface: '2026-12-11', actual: 25 },
    { id: 'm4', completed: '2026-12-13T09:30:00.000Z', surface: '2026-12-13', actual: 20 },
    { id: 'm5', completed: '2026-12-14T10:00:00.000Z', surface: '2026-12-14' },
    { id: 'm6', completed: '2026-12-17T10:05:00.000Z', surface: '2026-12-14' },
  ];
  const materials = materialSeeds.map((seed) =>
    finished({ ...seed, text: 'Order materials', job: JOB_ROOF, estimate: 30 })
  );

  const gutterSeeds: TaskSeed[] = [
    { id: 'n1', completed: '2026-11-17T08:00:00.000Z', surface: '2026-11-17' },
    { id: 'n2', completed: '2026-11-18T08:00:00.000Z', surface: '2026-11-17' },
    { id: 'n3', completed: '2026-11-19T08:00:00.000Z', surface: '2026-11-17' },
    { id: 'n4', completed: '2026-11-20T08:00:00.000Z', surface: '2026-11-16' },
    { id: 'n5', completed: '2026-11-21T08:00:00.000Z', surface: '2026-11-21' },
  ];
  const gutters = gutterSeeds.map((seed) =>
    finished({ ...seed, text: 'Clean gutters at Bath', job: JOB_BATH, estimate: 45 })
  );

  // 300 older finished tasks over the rest of the year: mostly untimed.
  const filler: AnalyticsTask[] = [];
  for (let i = 0; i < 300; i += 1) {
    const ymd = addDaysYmd('2025-12-28', i % 260);
    const hour = 7 + (i % 9);
    const minute = (i * 7) % 60;
    const timed = i < 20;
    filler.push(
      finished({
        id: `f${String(i).padStart(3, '0')}`,
        text: 'General maintenance at Matakana',
        completed: `${ymd}T${pad(hour)}:${pad(minute)}:00.000Z`,
        surface: ymd,
        created: `${ymd}T06:00:00.000Z`,
        job: JOB_ROOF,
        estimate: 30,
        actual: timed ? 25 : null,
      })
    );
  }

  const doneTasks = [...site, ...draft, ...materials, ...gutters, ...filler];

  const openTasks: AnalyticsTask[] = [
    {
      id: 'o1',
      text: 'Check flashing at Matakana',
      status: 'pending',
      created_at: '2026-12-20T08:00:00.000Z',
      completed_at: null,
      due_date: '2026-12-24',
      surface_date: null,
      estimate_mins: 30,
    },
    {
      id: 'o2',
      text: 'Book scaffold for Ashworth',
      status: 'pending',
      created_at: '2026-11-20T08:00:00.000Z',
      completed_at: null,
      due_date: null,
      surface_date: '2026-11-25',
      estimate_mins: 15,
    },
    {
      id: 'o3',
      text: 'Send variation quote',
      status: 'active',
      created_at: '2026-10-01T08:00:00.000Z',
      completed_at: null,
      due_date: '2026-11-01',
      surface_date: null,
      estimate_mins: 45,
    },
    {
      id: 'o4',
      text: 'Replace broken tile at Matakana',
      status: 'pending',
      created_at: '2026-09-01T08:00:00.000Z',
      completed_at: null,
      due_date: null,
      surface_date: null,
      estimate_mins: 60,
    },
    {
      id: 'o5',
      text: 'Return unused ridge caps',
      status: 'pending',
      created_at: '2026-12-10T08:00:00.000Z',
      completed_at: null,
      due_date: '2026-12-15',
      surface_date: null,
      estimate_mins: 20,
    },
  ];

  const meetings: AnalyticsMeeting[] = [
    {
      id: 'meet1',
      text: 'Client call — Ashworth',
      duration_mins: 60,
      start_time: '2026-12-01T09:00:00.000Z',
      status: 'scheduled',
      created_at: '2026-11-28T09:00:00.000Z',
      kind: 'call',
    },
    {
      id: 'meet2',
      text: 'Site meeting — Holloway',
      duration_mins: 60,
      start_time: '2026-12-08T09:00:00.000Z',
      status: 'scheduled',
      created_at: '2026-12-01T09:00:00.000Z',
      kind: 'meeting',
    },
    {
      id: 'meet3',
      text: 'Supplier review',
      duration_mins: 90,
      start_time: '2026-12-15T14:30:00.000Z',
      status: 'completed',
      created_at: '2026-12-10T09:00:00.000Z',
      kind: 'meeting',
    },
    {
      id: 'meet4',
      text: 'Quote follow-up — Bramble',
      duration_mins: 30,
      start_time: '2026-12-03T10:00:00.000Z',
      status: 'scheduled',
      created_at: '2026-11-30T09:00:00.000Z',
      kind: 'call',
    },
    {
      id: 'meet5',
      text: 'Builder catch-up',
      duration_mins: 45,
      start_time: '2026-11-20T09:00:00.000Z',
      status: 'completed',
      created_at: '2026-11-15T09:00:00.000Z',
      kind: 'meeting',
    },
    {
      id: 'meet-cancelled',
      text: 'Cancelled call',
      duration_mins: 60,
      start_time: '2026-12-10T09:00:00.000Z',
      status: 'cancelled',
      created_at: '2026-12-01T09:00:00.000Z',
      kind: 'call',
    },
    {
      id: 'meet-old',
      text: 'Old meeting',
      duration_mins: 60,
      start_time: '2026-08-01T09:00:00.000Z',
      status: 'completed',
      created_at: '2026-07-20T09:00:00.000Z',
      kind: 'meeting',
    },
  ];

  // Prediction history supplies real minutes for the untimed draft-quote kind.
  const predictionSeeds = [
    { id: 'p1', completed: '2026-12-02T08:00:00.000Z', actual: 60 },
    { id: 'p2', completed: '2026-12-09T09:00:00.000Z', actual: 55 },
    { id: 'p3', completed: '2026-12-16T10:30:00.000Z', actual: 50 },
    { id: 'p4', completed: '2026-12-23T09:00:00.000Z', actual: 65 },
  ];
  const predictions: AnalyticsPrediction[] = predictionSeeds.map((seed) => ({
    id: seed.id,
    task_text: 'Draft quote for Holloway',
    cluster_label: 'draft quote',
    estimated_mins: 30,
    suggested_mins: 30,
    actual_mins: seed.actual,
    actual_source: 'timer',
    logged_at: seed.completed,
    completed_at: seed.completed,
  }));

  return {
    doneTasks,
    openTasks,
    meetings,
    jobs: JOBS,
    predictions,
    now: NOW,
    timeZone: TZ,
  };
}

describe('computeAnalytics — owner-shaped history', () => {
  it('uses all loaded history and counts completions by week, month and month-over-month', () => {
    const data = computeAnalytics({ ...ownerAccount(), rangeDays: 90 });

    expect(data.coverage.doneLoaded).toBe(325);
    expect(data.coverage.doneInRange).toBe(25);
    expect(data.coverage.openLoaded).toBe(5);
    expect(data.coverage.meetingsInRange).toBe(5);
    expect(data.coverage.predictionsUsed).toBe(4);
    expect(data.rangeStart).toBe('2026-09-28');
    expect(data.rangeEnd).toBe('2026-12-26');
    expect(data.rangeLabel).toBe('28 Sep – 26 Dec');

    expect(data.completed.total).toBe(25);
    expect(data.completed.thisMonth).toBe(20);
    expect(data.completed.lastMonth).toBe(5);
    expect(data.completed.monthChangePct).toBe(300);
    expect(data.completed.weeklyAverage).toBe(1.9);
    expect(data.completed.monthlyAverage).toBe(8.5);
    expect(data.completed.chartReady).toBe(true);
    expect(data.completed.insight).toBe(
      '25 tasks finished in the last 90 days (1.9 a week). This month so far: 20, up 300% on last month (5).'
    );

    expect(data.completed.weeklyBuckets).toHaveLength(13);
    expect(data.completed.activeWeeks).toBe(5);
    const weekCounts = Object.fromEntries(
      data.completed.weeklyBuckets.map((bucket) => [bucket.key, bucket.count])
    );
    expect(weekCounts['2026-11-16']).toBe(5);
    expect(weekCounts['2026-11-23']).toBe(0);
    expect(weekCounts['2026-11-30']).toBe(6);
    expect(weekCounts['2026-12-07']).toBe(7);
    expect(weekCounts['2026-12-14']).toBe(5);
    expect(weekCounts['2026-12-21']).toBe(2);

    expect(data.completed.monthlyBuckets.map((bucket) => [bucket.key, bucket.count])).toEqual([
      ['2026-09', 0],
      ['2026-10', 0],
      ['2026-11', 5],
      ['2026-12', 20],
    ]);

    const weekOf7 = data.completed.weeklyBuckets.find((bucket) => bucket.key === '2026-12-07');
    expect(weekOf7?.fullLabel).toBe('Week of 7 Dec');
    expect(weekOf7?.tasks).toHaveLength(7);
    expect(weekOf7?.tasks.some((task) => task.text === 'Site visit at Matakana')).toBe(true);
  });

  it('measures on-time vs slipped work, how often and how far it slips', () => {
    const data = computeAnalytics({ ...ownerAccount(), rangeDays: 90 }).onTime;

    expect(data.plannedCount).toBe(25);
    expect(data.onTimeCount).toBe(13);
    expect(data.slippedCount).toBe(12);
    expect(data.onTimePct).toBe(52);
    expect(data.slippedPct).toBe(48);
    expect(data.medianSlipDays).toBe(2);
    expect(data.maxSlipDays).toBe(5);
    expect(data.slippedOver3Days).toBe(3);
    expect(data.untrackedCount).toBe(0);
    expect(data.chartReady).toBe(true);
    expect(data.insight).toBe(
      '48% of planned work slips to another day (12 of 25). When it slips it is usually 2 days late; worst 5 days.'
    );
    expect(data.onTimeTasks).toHaveLength(13);
    expect(data.slippedTasks).toHaveLength(12);
    expect(data.slippedTasks[0].meta).toContain('5 days late');
    expect(data.onTimeTasks.some((task) => task.meta.includes('on time'))).toBe(true);
  });

  it('breaks down planned and real time by kind, place, client and job', () => {
    const data = computeAnalytics({ ...ownerAccount(), rangeDays: 90 });

    expect(data.time.finishedTasks).toBe(25);
    expect(data.time.filteredTasks).toBe(25);
    expect(data.time.estimatedTasks).toBe(25);
    expect(data.time.measuredTasks).toBe(7);
    expect(data.time.totalPlannedMins).toBe(915);
    expect(data.time.totalMeasuredMins).toBe(545);

    const kinds = data.time.breakdown.kind;
    expect(kinds.map((row) => row.key)).toEqual([
      'site-visit',
      'draft-quote',
      'clean-gutter',
      'order-material',
    ]);

    const site = kinds[0];
    expect(site.label).toBe('site visit');
    expect(site.count).toBe(6);
    expect(site.plannedMins).toBe(270);
    expect(site.plannedCount).toBe(6);
    expect(site.measuredCount).toBe(4);
    expect(site.measuredMins).toBe(480);
    expect(site.measuredSource).toBe('tasks');
    expect(site.medianEstimateMins).toBe(45);
    expect(site.medianMeasuredMins).toBe(120);
    expect(site.overrun).toBe(true);
    expect(site.overrunRatio).toBeCloseTo(2.6667, 3);
    expect(site.tasks).toHaveLength(6);
    expect(site.tasks[0].text).toBe('Site visit at Matakana');

    const draft = kinds[1];
    expect(draft.label).toBe('draft quote');
    expect(draft.count).toBe(8);
    expect(draft.plannedMins).toBe(240);
    expect(draft.measuredCount).toBe(4);
    expect(draft.measuredMins).toBe(230);
    expect(draft.measuredSource).toBe('prediction');
    expect(draft.medianEstimateMins).toBe(30);
    expect(draft.medianMeasuredMins).toBe(57.5);
    expect(draft.overrun).toBe(true);
    expect(draft.overrunRatio).toBeCloseTo(1.9167, 3);

    const gutters = kinds[2];
    expect(gutters.label).toBe('clean gutters');
    expect(gutters.count).toBe(5);
    expect(gutters.plannedMins).toBe(225);
    expect(gutters.measuredCount).toBe(0);
    expect(gutters.measuredSource).toBeNull();
    expect(gutters.overrun).toBe(false);

    const materials = kinds[3];
    expect(materials.label).toBe('order materials');
    expect(materials.count).toBe(6);
    expect(materials.plannedMins).toBe(180);
    expect(materials.measuredCount).toBe(3);
    expect(materials.measuredMins).toBe(65);
    expect(materials.medianEstimateMins).toBe(30);
    expect(materials.medianMeasuredMins).toBe(20);
    expect(materials.overrun).toBe(false);

    expect(data.time.insightByDimension.kind).toBe(
      'Most planned time goes to site visit: 4h 30m across 6 tasks. Site visit runs over: median 2h against 45m planned (2.7x, 4 timed tasks).'
    );

    expect(data.time.breakdown.place.map((row) => [row.label, row.count, row.plannedMins])).toEqual([
      ['Matakana', 12, 450],
      ['Keynsham', 8, 240],
      ['Bath', 5, 225],
    ]);
    expect(data.time.breakdown.client.map((row) => [row.label, row.count, row.plannedMins])).toEqual([
      ['Ashworth', 12, 450],
      ['Holloway', 8, 240],
      ['Bramble', 5, 225],
    ]);
    expect(data.time.breakdown.job.map((row) => [row.label, row.count, row.plannedMins])).toEqual([
      ['Ashworth roof', 12, 450],
      ['Holloway extension', 8, 240],
      ['Bramble bathroom', 5, 225],
    ]);
    expect(data.time.insightByDimension.place).toContain(
      'Most planned time is at Matakana: 7h 30m across 12 tasks.'
    );
    expect(data.time.insightByDimension.client).toContain('Ashworth');
    expect(data.time.coverageByDimension.kind).toEqual({ included: 25, withoutLabel: 0 });
    expect(data.time.coverageByDimension.place).toEqual({ included: 25, withoutLabel: 0 });
  });

  it('narrows the breakdown with the kind filter while keeping all kind options', () => {
    const data = computeAnalytics({ ...ownerAccount(), rangeDays: 90, kindFilter: 'site-visit' });

    expect(data.time.kindFilter).toBe('site-visit');
    expect(data.time.kindFilterLabel).toBe('site visit');
    expect(data.time.kindOptions).toHaveLength(4);
    expect(data.time.finishedTasks).toBe(25);
    expect(data.time.filteredTasks).toBe(6);
    expect(data.time.estimatedTasks).toBe(6);
    expect(data.time.measuredTasks).toBe(4);
    expect(data.time.totalPlannedMins).toBe(270);
    expect(data.time.totalMeasuredMins).toBe(480);
    expect(data.time.breakdown.kind).toHaveLength(1);
    expect(data.time.breakdown.kind[0].key).toBe('site-visit');
    expect(data.time.breakdown.place.map((row) => [row.label, row.count])).toEqual([['Matakana', 6]]);
    expect(data.time.breakdown.client.map((row) => [row.label, row.count])).toEqual([['Ashworth', 6]]);
    expect(data.time.breakdown.job.map((row) => [row.label, row.count])).toEqual([['Ashworth roof', 6]]);
    expect(data.time.insightByDimension.kind).toContain('Site visit runs over');

    const unknown = computeAnalytics({ ...ownerAccount(), rangeDays: 90, kindFilter: 'missing-kind' });
    expect(unknown.time.kindFilter).toBeNull();
    expect(unknown.time.filteredTasks).toBe(25);
  });

  it('measures when work is finished: weekday, time of day and busiest hour', () => {
    const data = computeAnalytics({ ...ownerAccount(), rangeDays: 90 }).when;

    const byDay = Object.fromEntries(data.weekdays.map((row) => [row.name, row]));
    expect(byDay.Tuesday.count).toBe(5);
    expect(byDay.Tuesday.perWeek).toBe(0.4);
    expect(byDay.Tuesday.sharePct).toBe(20);
    expect(byDay.Monday.count).toBe(3);
    expect(byDay.Wednesday.count).toBe(4);
    expect(data.busiestWeekday?.name).toBe('Tuesday');
    expect(data.busiestWeekday?.count).toBe(5);
    expect(data.busiestHour).toEqual({ hour: 8, label: '8am', count: 9 });

    expect(data.byTenAmCount).toBe(19);
    expect(data.byTenAmPct).toBe(76);
    expect(data.medianFinishMinutes).toBe(540);
    expect(data.medianFinishLabel).toBe('9am');
    expect(data.chartReady).toBe(true);
    expect(data.insight).toBe(
      'You finish 76% of tasks by 10am (median 9am). Tuesdays are busiest: 5 tasks, 0.4 a week.'
    );

    const periods = Object.fromEntries(data.periods.map((row) => [row.key, row]));
    expect(periods.morning.count).toBe(24);
    expect(periods.morning.sharePct).toBe(96);
    expect(periods.afternoon.count).toBe(1);
    expect(periods.evening.count).toBe(0);
    expect(periods.night.count).toBe(0);
    expect(byDay.Tuesday.tasks).toHaveLength(5);
  });

  it('describes open work by age, overdue, stuck and oldest first', () => {
    const data = computeAnalytics({ ...ownerAccount(), rangeDays: 90 }).open;

    expect(data.total).toBe(5);
    expect(data.overdue).toBe(3);
    expect(data.pastPlanned).toBe(1);
    expect(data.stuck).toBe(4);
    expect(data.medianAgeDays).toBe(36);
    expect(data.oldestAgeDays).toBe(116);
    expect(data.chartReady).toBe(true);
    expect(data.ageBuckets.map((bucket) => [bucket.key, bucket.count])).toEqual([
      ['0-7', 1],
      ['8-30', 1],
      ['31-90', 2],
      ['90+', 1],
    ]);
    expect(data.oldest.map((task) => task.id)).toEqual(['o4', 'o3', 'o2', 'o5', 'o1']);
    expect(data.oldest[0].text).toBe('Replace broken tile at Matakana');
    expect(data.oldest[0].ageDays).toBe(116);
    expect(data.overdueTasks.map((task) => task.id)).toEqual(['o3', 'o5', 'o1']);
    expect(data.stuckTasks.map((task) => task.id)).toEqual(['o4', 'o3', 'o2', 'o5']);
    expect(data.pastPlannedTasks.map((task) => task.id)).toEqual(['o2']);
    expect(data.insight).toBe(
      '5 open tasks: 3 overdue, 4 stuck (30+ days old or 7+ days overdue). Oldest: “Replace broken tile at Matakana” (116 days).'
    );
    expect(data.ageBuckets[0].tasks[0].meta).toContain('due 2 days ago');
  });

  it('adds up meeting hours, busiest days and regular slots', () => {
    const data = computeAnalytics({ ...ownerAccount(), rangeDays: 90 }).meetings;

    expect(data.count).toBe(5);
    expect(data.totalMins).toBe(285);
    expect(data.avgMins).toBe(57);
    expect(data.busiestWeekday?.name).toBe('Tuesday');
    expect(data.busiestWeekday?.count).toBe(3);
    expect(data.busiestWeekday?.mins).toBe(210);
    expect(data.topSlot?.label).toBe('Tue 9am');
    expect(data.topSlot?.count).toBe(2);
    expect(data.topSlot?.sharePct).toBe(40);
    expect(data.slots.map((slot) => [slot.label, slot.count])).toEqual([
      ['Tue 9am', 2],
      ['Tue 2:30pm', 1],
      ['Fri 9am', 1],
      ['Thu 10am', 1],
    ]);
    expect(data.chartReady).toBe(true);
    expect(data.insight).toBe(
      'You spent 4h 45m in 5 meetings (average 57m). Tuesdays are busiest (3h 30m). Most regular slot: Tue 9am (2 of 5).'
    );
    expect(data.weekdays.find((row) => row.name === 'Tuesday')?.meetings).toHaveLength(3);
  });

  it('changes totals and buckets with the time range filter', () => {
    const last30 = computeAnalytics({ ...ownerAccount(), rangeDays: 30 });
    expect(last30.rangeName).toBe('30 days');
    expect(last30.rangeStart).toBe('2026-11-27');
    expect(last30.rangeLabel).toBe('27 Nov – 26 Dec');
    expect(last30.coverage.doneInRange).toBe(20);
    expect(last30.completed.total).toBe(20);
    expect(last30.completed.thisMonth).toBe(20);
    expect(last30.completed.lastMonth).toBe(5);
    expect(last30.completed.monthChangePct).toBe(300);
    expect(last30.completed.weeklyAverage).toBe(4.7);
    expect(last30.completed.activeWeeks).toBe(4);
    expect(last30.completed.weeklyBuckets.map((bucket) => bucket.count)).toEqual([0, 6, 7, 5, 2]);
    expect(last30.completed.monthlyBuckets.map((bucket) => [bucket.key, bucket.count])).toEqual([
      ['2026-11', 0],
      ['2026-12', 20],
    ]);
    expect(last30.completed.insight).toBe(
      '20 tasks finished in the last 30 days (4.7 a week). This month so far: 20, up 300% on last month (5).'
    );
    expect(last30.open.total).toBe(5);
    expect(last30.meetings.count).toBe(4);

    const year = computeAnalytics({ ...ownerAccount(), rangeDays: 365 });
    expect(year.rangeName).toBe('12 months');
    expect(year.coverage.doneInRange).toBe(325);
    expect(year.completed.total).toBe(325);
    expect(year.completed.monthlyBuckets).toHaveLength(13);
    expect(year.completed.chartReady).toBe(true);
    expect(year.completed.weeklyBuckets.length).toBeGreaterThan(50);
  });
});

describe('computeAnalytics — empty and small accounts', () => {
  it('reports zeroes and nulls honestly for an empty account', () => {
    const data = computeAnalytics({
      doneTasks: [],
      openTasks: [],
      meetings: [],
      jobs: [],
      predictions: [],
      now: NOW,
      timeZone: TZ,
      rangeDays: 30,
    });

    expect(data.coverage.doneLoaded).toBe(0);
    expect(data.completed.total).toBe(0);
    expect(data.completed.chartReady).toBe(false);
    expect(data.completed.insight).toBe('No finished tasks in the last 30 days.');
    expect(data.onTime.plannedCount).toBe(0);
    expect(data.onTime.onTimePct).toBeNull();
    expect(data.onTime.slippedPct).toBeNull();
    expect(data.onTime.medianSlipDays).toBeNull();
    expect(data.onTime.maxSlipDays).toBeNull();
    expect(data.onTime.chartReady).toBe(false);
    expect(data.onTime.insight).toBe('No finished tasks in this range had a planned day.');
    expect(data.time.finishedTasks).toBe(0);
    expect(data.time.totalPlannedMins).toBe(0);
    expect(data.time.totalMeasuredMins).toBe(0);
    expect(data.time.breakdown.kind).toEqual([]);
    expect(data.time.breakdown.place).toEqual([]);
    expect(data.time.breakdown.client).toEqual([]);
    expect(data.time.breakdown.job).toEqual([]);
    expect(data.time.kindOptions).toEqual([]);
    expect(data.time.insightByDimension.kind).toBe('No finished tasks in the last 30 days.');
    expect(data.when.weekdays.every((row) => row.count === 0)).toBe(true);
    expect(data.when.byTenAmPct).toBeNull();
    expect(data.when.medianFinishLabel).toBeNull();
    expect(data.when.busiestWeekday).toBeNull();
    expect(data.when.busiestHour).toBeNull();
    expect(data.when.chartReady).toBe(false);
    expect(data.when.insight).toBe('No finished tasks in the last 30 days.');
    expect(data.open.total).toBe(0);
    expect(data.open.overdue).toBe(0);
    expect(data.open.stuck).toBe(0);
    expect(data.open.medianAgeDays).toBeNull();
    expect(data.open.chartReady).toBe(false);
    expect(data.open.insight).toBe('No open tasks.');
    expect(data.open.ageBuckets.every((bucket) => bucket.count === 0)).toBe(true);
    expect(data.meetings.count).toBe(0);
    expect(data.meetings.totalMins).toBe(0);
    expect(data.meetings.avgMins).toBeNull();
    expect(data.meetings.topSlot).toBeNull();
    expect(data.meetings.chartReady).toBe(false);
    expect(data.meetings.insight).toBe('No meetings in the last 30 days.');
  });

  it('shows real numbers without trend charts for a small account', () => {
    const doneTasks: AnalyticsTask[] = [
      finished({
        id: 's1',
        text: 'Site visit at Matakana',
        completed: '2026-12-24T09:00:00.000Z',
        surface: '2026-12-24',
        estimate: 45,
        location: 'Matakana',
      }),
      finished({
        id: 's2',
        text: 'Reply to builder',
        completed: '2026-12-24T10:30:00.000Z',
        source: 'came_up',
        created: '2026-12-23T08:00:00.000Z',
        estimate: 30,
      }),
    ];
    const openTasks: AnalyticsTask[] = [
      {
        id: 'so1',
        text: 'Order ridge caps',
        status: 'pending',
        created_at: '2026-12-25T08:00:00.000Z',
        completed_at: null,
        due_date: '2026-12-28',
        surface_date: null,
        estimate_mins: 15,
      },
    ];
    const meetings: AnalyticsMeeting[] = [
      {
        id: 'sm1',
        text: 'Quick call',
        duration_mins: 45,
        start_time: '2026-12-23T10:00:00.000Z',
        status: 'completed',
        created_at: '2026-12-20T09:00:00.000Z',
        kind: 'call',
      },
    ];

    const data = computeAnalytics({
      doneTasks,
      openTasks,
      meetings,
      jobs: [],
      predictions: [],
      now: NOW,
      timeZone: TZ,
      rangeDays: 30,
    });

    expect(data.completed.total).toBe(2);
    expect(data.completed.chartReady).toBe(false);
    expect(data.completed.insight).toBe(
      '2 tasks finished in the last 30 days (0.5 a week). This month so far: 2, last month had 0.'
    );

    expect(data.onTime.plannedCount).toBe(1);
    expect(data.onTime.onTimeCount).toBe(1);
    expect(data.onTime.slippedCount).toBe(0);
    expect(data.onTime.onTimePct).toBe(100);
    expect(data.onTime.slippedPct).toBe(0);
    expect(data.onTime.untrackedCount).toBe(1);
    expect(data.onTime.chartReady).toBe(false);
    expect(data.onTime.insight).toBe(
      'All 1 planned task finished on time or early (100% on time). 1 had no planned day.'
    );

    expect(data.time.breakdown.kind).toHaveLength(2);
    expect(data.time.totalPlannedMins).toBe(75);
    expect(data.time.measuredTasks).toBe(0);
    expect(data.time.insightByDimension.kind).toContain(
      'No real minutes recorded here; planned time comes from estimates only.'
    );

    expect(data.when.byTenAmPct).toBe(50);
    expect(data.when.medianFinishMinutes).toBe(585);
    expect(data.when.medianFinishLabel).toBe('9:45am');
    expect(data.when.chartReady).toBe(false);
    expect(data.when.insight).toContain('You finish 50% of tasks by 10am');

    expect(data.open.total).toBe(1);
    expect(data.open.medianAgeDays).toBe(1);
    expect(data.open.chartReady).toBe(false);
    expect(data.open.insight).toContain('1 open task: none overdue, none stuck');

    expect(data.meetings.count).toBe(1);
    expect(data.meetings.totalMins).toBe(45);
    expect(data.meetings.chartReady).toBe(false);
    expect(data.meetings.insight).toBe(
      'You spent 45m in 1 meeting (average 45m). Wednesdays are busiest (45m). No regular slot repeated yet.'
    );
  });
});
