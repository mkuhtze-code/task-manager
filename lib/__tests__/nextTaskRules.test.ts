import { describe, expect, it } from 'vitest';
import {
  buildNextTaskCommitments,
  buildNextWorkProjection,
  type NextTaskRulePreference,
} from '@/lib/nextTaskRules';
import type { Task } from '@/lib/taskTypes';

const NOW = new Date(2026, 2, 2, 9, 0);
const WORK_START = 8 * 60;
const WORK_END = 16 * 60;

function task(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    text: id,
    status: 'pending',
    estimate_mins: 30,
    logged_mins: 0,
    order_index: 0,
    due_today: false,
    due_date: null,
    surface_date: null,
    intended_time: null,
    time_role: null,
    requires_visit: null,
    location_text: null,
    drive_mins_to_next: 0,
    ...overrides,
  } as Task;
}

function rule(before: string, after: string, evidence = 1): NextTaskRulePreference {
  return {
    before_task_id: before,
    after_task_id: after,
    before_label: before,
    after_label: after,
    evidence_count: evidence,
  };
}

function project(tasks: Task[], extra: Record<string, unknown> = {}) {
  return buildNextWorkProjection({
    tasks,
    now: NOW,
    workStartMins: WORK_START,
    workEndMins: WORK_END,
    ...extra,
  });
}

describe('next work ranking tiers', () => {
  it('orders active, fixed clock, due, fits, unknown and later before any learned tie', () => {
    const tasks = [
      task('later', { estimate_mins: 500 }),
      task('unknown', { estimate_mins: 0 }),
      task('fits'),
      task('due', { due_today: true }),
      task('fixed', { intended_time: '14:00' }),
      task('active', { status: 'active' }),
    ];

    const result = project(tasks);

    expect(result.orderedIds).toEqual(['active', 'fixed', 'due', 'fits', 'unknown', 'later']);
    expect(result.nextTaskId).toBe('active');
    expect(result.evidenceById.fixed.tier).toBe('fixed_clock');
    expect(result.evidenceById.due.tier).toBe('due');
    expect(result.evidenceById.fits.tier).toBe('fits_window');
    expect(result.evidenceById.unknown.tier).toBe('fit_unknown');
    expect(result.evidenceById.later.tier).toBe('later');
  });

  it('keeps an unknown estimate unknown and never invents a number or end time', () => {
    const result = project([task('unknown', { estimate_mins: 0 })]);
    const evidence = result.evidenceById.unknown;

    expect(evidence.unknownEstimate).toBe(true);
    expect(evidence.windowStartMs).toBeNull();
    expect(evidence.windowEndMs).toBeNull();
    expect(evidence.windowLabel).toBe('');
    expect(evidence.why.join(' ')).not.toMatch(/unknown/i);
    expect(evidence.windowLabel).not.toMatch(/\d{1,2}:\d{2}/);
  });

  it('keeps unknown travel unknown and does not place a guessed clock window', () => {
    const result = project([
      task('travel', {
        estimate_mins: 30,
        requires_visit: true,
        location_text: 'Bramble Close',
        drive_mins_to_next: 0,
      }),
    ]);
    const evidence = result.evidenceById.travel;

    expect(evidence.tier).toBe('fit_unknown');
    expect(evidence.unknownEstimate).toBe(false);
    expect(evidence.unknownTravel).toBe(true);
    expect(evidence.windowStartMs).toBeNull();
    expect(evidence.windowEndMs).toBeNull();
    expect(evidence.windowLabel).toBe('');
    expect(evidence.why.join(' ')).not.toMatch(/unknown/i);
  });

  it('uses known stored travel and estimate to fit before a fixed commitment', () => {
    const result = project(
      [
        task('site', {
          estimate_mins: 30,
          requires_visit: true,
          location_text: 'Bramble Close',
          drive_mins_to_next: 15,
        }),
      ],
      {
        commitments: [
          {
            start: new Date(2026, 2, 2, 10, 0),
            end: new Date(2026, 2, 2, 10, 30),
            title: 'Site meeting',
          },
        ],
      }
    );
    const evidence = result.evidenceById.site;

    expect(evidence.tier).toBe('fits_window');
    expect(evidence.windowLabel).toBe('9:15a–9:45a');
    expect(evidence.why).toContain('Travel 15m');
    expect(evidence.why).toContain('Fits before Site meeting 10a');
  });

  it('treats conditional tasks as not part of the open ranking', () => {
    const result = project([
      task('conditional', { time_role: 'conditional' }),
      task('open'),
    ]);

    expect(result.orderedIds).toEqual(['open']);
  });

  it('skips a task fixed outside the saved working window', () => {
    const result = project([
      task('evening', { intended_time: '19:00' }),
      task('daytime', { intended_time: '10:00' }),
    ]);

    expect(result.orderedIds).toEqual(['daytime']);
    expect(result.nextTaskId).toBe('daytime');
  });

  it('skips a task with an open wait and picks the next unblocked one', () => {
    const result = project([
      task('waiting'),
      task('ready'),
    ], { blockedTaskIds: ['waiting'] });

    expect(result.orderedIds).toEqual(['ready']);
    expect(result.nextTaskId).toBe('ready');
  });
});

describe('next work tie-breaks', () => {
  it('uses an owner rule inside one tier before carried work and estimate', () => {
    const tasks = [
      task('a', { estimate_mins: 15, order_index: 0 }),
      task('b', { estimate_mins: 90, order_index: 5 }),
    ];
    const result = project(tasks, { rules: [rule('b', 'a', 2)] });

    expect(result.orderedIds).toEqual(['b', 'a']);
    expect(result.evidenceById.a.why.join(' ')).toContain('Your order after "b"');
    expect(result.evidenceById.a.why.join(' ')).toContain('2×');
  });

  it('does not let an owner rule cross into a different tier', () => {
    const tasks = [
      task('flex'),
      task('due', { due_today: true }),
      task('fixed', { intended_time: '10:00' }),
    ];
    const result = project(tasks, { rules: [rule('flex', 'due'), rule('flex', 'fixed')] });

    expect(result.orderedIds).toEqual(['fixed', 'due', 'flex']);
    expect(result.evidenceById.flex.why.join(' ')).not.toContain('Your order');
  });

  it('puts carried work first within one tier', () => {
    const tasks = [
      task('fresh', { estimate_mins: 10, order_index: 0 }),
      task('carried', { estimate_mins: 60, order_index: 4, surface_date: '2026-03-01' }),
    ];
    const result = project(tasks);

    expect(result.orderedIds).toEqual(['carried', 'fresh']);
    expect(result.evidenceById.carried.why).toContain('Carried work');
  });

  it('puts the shorter stored estimate first within one tier', () => {
    const tasks = [
      task('long', { estimate_mins: 60, order_index: 0 }),
      task('short', { estimate_mins: 20, order_index: 4 }),
    ];
    const result = project(tasks);

    expect(result.orderedIds).toEqual(['short', 'long']);
  });

  it('falls back to order_index when estimate and carried state tie', () => {
    const tasks = [
      task('later-index', { order_index: 5 }),
      task('earlier-index', { order_index: 1 }),
    ];
    const result = project(tasks);

    expect(result.orderedIds).toEqual(['earlier-index', 'later-index']);
  });

  it('falls back to the base order when owner rules form a cycle', () => {
    const tasks = [task('a'), task('b')];
    const result = project(tasks, { rules: [rule('a', 'b'), rule('b', 'a')] });

    expect(result.orderedIds).toEqual(['a', 'b']);
    expect(result.evidenceById.a.windowLabel).toBeTruthy();
  });

  it('keeps a locked manual order while still computing evidence', () => {
    const tasks = [
      task('due', { due_today: true }),
      task('later', { estimate_mins: 500 }),
    ];
    const result = project(tasks, { lockOrderIds: ['later', 'due'] });

    expect(result.orderedIds).toEqual(['later', 'due']);
    expect(result.nextTaskId).toBe('later');
    expect(result.evidenceById.later.tier).toBe('later');
    expect(result.evidenceById.due.tier).toBe('due');
  });

  it('builds next-after links for “Not this one” without hiding the task', () => {
    const tasks = [task('first'), task('second'), task('third')];
    const result = project(tasks);

    expect(result.nextAfterTaskIdById).toEqual({
      first: 'second',
      second: 'third',
      third: null,
    });
    expect(result.orderedIds).toContain('first');
  });
});

describe('next task commitments', () => {
  it('keeps timed commitments, skips all-day rows, and derives a missing end from duration', () => {
    const rows = buildNextTaskCommitments([
      { title: 'All day', start_at: '2026-03-02T00:00:00', end_at: '2026-03-03T00:00:00', all_day: true },
      { title: 'Call', start_time: '2026-03-02T10:00:00', duration_mins: 45 },
      { title: 'No duration', start_at: '2026-03-02T11:00:00' },
      { title: 'Zero duration', start_at: '2026-03-02T12:00:00', duration_mins: 0 },
    ]);

    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe('Call');
    expect(rows[0].end.getTime() - rows[0].start.getTime()).toBe(45 * 60000);
  });
});
