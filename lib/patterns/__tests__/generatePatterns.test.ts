import { describe, expect, it } from 'vitest';
import {
  durationRulesFromActions,
  generatePatterns,
  matchDurationRule,
  type PatternMeeting,
  type PatternTask,
  type PatternActionRow,
} from '@/lib/patterns/generatePatterns';

const NOW = '2026-12-26T12:00:00.000Z';

function task(overrides: Partial<PatternTask> & { id: string; text: string }): PatternTask {
  return {
    status: 'done',
    estimate_mins: 60,
    actual_mins: 60,
    completed_at: '2026-12-10T10:00:00.000Z',
    location_text: null,
    actual_source: 'measured',
    ...overrides,
  };
}

describe('pattern generation gating', () => {
  it('never teases with junk count near-misses like "timer has 2 timed tasks"', () => {
    const result = generatePatterns({
      tasks: [
        task({ id: '1', text: 'Site visit at Matakana', actual_mins: 100, completed_at: '2026-12-01T10:00:00.000Z' }),
        task({ id: '2', text: 'Site visit at Bramble', actual_mins: 102, completed_at: '2026-12-05T10:00:00.000Z' }),
        task({ id: '3', text: 'timer', actual_mins: 10, completed_at: '2026-12-03T10:00:00.000Z' }),
        task({ id: '4', text: 'timer', actual_mins: 12, completed_at: '2026-12-06T10:00:00.000Z' }),
      ],
      now: NOW,
    });
    expect(result.patterns).toHaveLength(0);
    expect(result.waiting).toHaveLength(0);
    expect(result.waiting.join(' ')).not.toMatch(/needs 3|has 2 timed/i);
  });

  it('shows a duration pattern only when the gap is real and repeated on different days', () => {
    const tasks = [
      task({ id: '1', text: 'Site visit at Matakana', actual_mins: 96, estimate_mins: 60, completed_at: '2026-12-01T10:00:00.000Z' }),
      task({ id: '2', text: 'Site visit at Matakana', actual_mins: 100, estimate_mins: 60, completed_at: '2026-12-05T10:00:00.000Z' }),
      task({ id: '3', text: 'Site visit at Matakana', actual_mins: 104, estimate_mins: 60, completed_at: '2026-12-09T10:00:00.000Z' }),
    ];
    const result = generatePatterns({ tasks, now: NOW, timeZone: 'UTC' });
    const duration = result.patterns.find((p) => p.kind === 'duration');
    expect(duration).toBeTruthy();
    expect(duration!.claim).toMatch(/Site visit takes about 1h 40m, not the 1h you usually allow/i);
    expect(duration!.count).toBe(3);
    expect(duration!.examples).toHaveLength(2);
    expect(duration!.examples[0].meta).toMatch(/took/);
    expect(duration!.action.kind).toBe('duration_rule');
    expect(duration!.action.buttonLabel).toMatch(/Use 1h 40m for site visit/i);
    expect(duration!.action.preview).toMatch(/Capture will offer 1h 40m/);

    // Same three tasks all on one day are one episode, not a pattern.
    const sameDay = generatePatterns({
      tasks: tasks.map((t) => ({ ...t, completed_at: '2026-12-01T10:00:00.000Z' })),
      now: NOW,
      timeZone: 'UTC',
    });
    expect(sameDay.patterns.find((p) => p.kind === 'duration')).toBeUndefined();
  });

  it('expires stale evidence instead of showing it forever', () => {
    const tasks = [
      task({ id: '1', text: 'Order materials', actual_mins: 100, estimate_mins: 60, completed_at: '2026-06-01T10:00:00.000Z' }),
      task({ id: '2', text: 'Order materials', actual_mins: 100, estimate_mins: 60, completed_at: '2026-06-03T10:00:00.000Z' }),
      task({ id: '3', text: 'Order materials', actual_mins: 100, estimate_mins: 60, completed_at: '2026-06-05T10:00:00.000Z' }),
    ];
    const result = generatePatterns({ tasks, now: NOW, timeZone: 'UTC' });
    expect(result.patterns).toHaveLength(0);
  });

  it('groups close variations into one pattern and drops duplicates', () => {
    const tasks = [
      task({ id: '1', text: 'Site visit at Matakana', actual_mins: 80, estimate_mins: 60, completed_at: '2026-12-01T10:00:00.000Z' }),
      task({ id: '2', text: 'Site visit at Bramble', actual_mins: 82, estimate_mins: 60, completed_at: '2026-12-05T10:00:00.000Z' }),
      task({ id: '3', text: 'Site visit at Turner', actual_mins: 84, estimate_mins: 60, completed_at: '2026-12-09T10:00:00.000Z' }),
    ];
    const result = generatePatterns({ tasks, now: NOW, timeZone: 'UTC' });
    const durations = result.patterns.filter((p) => p.kind === 'duration');
    expect(durations).toHaveLength(1);
    expect(durations[0].label).toBe('site visit');
    expect(durations[0].count).toBe(3);
    expect(new Set(result.patterns.map((p) => p.id)).size).toBe(result.patterns.length);
  });

  it('learns a place pattern from tasks and meetings together', () => {
    const tasks = [
      task({ id: '1', text: 'Site visit at Matakana', actual_mins: 240, estimate_mins: 120, completed_at: '2026-12-01T10:00:00.000Z' }),
      task({ id: '2', text: 'Site visit at Matakana', actual_mins: 250, estimate_mins: 120, completed_at: '2026-12-08T10:00:00.000Z' }),
    ];
    const meetings: PatternMeeting[] = [
      {
        id: 'm1',
        text: 'Measure up at Matakana',
        duration_mins: 240,
        start_time: '2026-12-15T09:00:00.000Z',
        status: 'completed',
        location_text: 'Matakana',
      },
    ];
    const result = generatePatterns({ tasks, meetings, now: NOW, timeZone: 'UTC' });
    const place = result.patterns.find((p) => p.kind === 'place');
    expect(place).toBeTruthy();
    expect(place!.claim).toBe('Work at Matakana takes about 4h.');
    expect(place!.consequence).toMatch(/half a day, not 2h/);
    expect(place!.count).toBe(3);
    expect(place!.examples.some((e) => e.meta.startsWith('meeting'))).toBe(true);
    expect(place!.action.kind).toBe('duration_rule');
    expect(place!.action.buttonLabel).toBe('Use 4h for Matakana');
  });

  it('finds a weekly routine and offers a better day', () => {
    // Four Sunday night quote sessions over four weeks.
    const sundays = ['2026-11-29', '2026-12-06', '2026-12-13', '2026-12-20'];
    const tasks = sundays.map((day, index) =>
      task({
        id: `q${index}`,
        text: 'Price up quote',
        estimate_mins: 45,
        actual_mins: 45,
        completed_at: `${day}T21:00:00.000Z`,
      })
    );
    const result = generatePatterns({ tasks, now: '2026-12-26T12:00:00.000Z', timeZone: 'UTC' });
    const weekday = result.patterns.find((p) => p.kind === 'weekday');
    expect(weekday).toBeTruthy();
    expect(weekday!.claim).toBe('You usually do price quote on Sunday night.');
    expect(weekday!.consequence).toMatch(/Sundays run heavy/);
    expect(weekday!.action.kind).toBe('weekday_task');
    expect(weekday!.action.payload.date).toBe('2026-12-28');
    expect(weekday!.action.preview).toMatch(/Adds the task “Plan price quote”/);
  });

  it('ranks by usefulness and caps the page at five sharp patterns', () => {
    const kinds = ['quote', 'invoice', 'materials', 'inspection', 'warranty', 'cleanup'];
    const tasks: PatternTask[] = [];
    kinds.forEach((kind, k) => {
      for (let i = 0; i < 3; i++) {
        const day = String(1 + i * 4).padStart(2, '0');
        tasks.push(
          task({
            id: `${kind}-${i}`,
            text: `Handle ${kind} job`,
            estimate_mins: 30,
            actual_mins: 60 + k * 5,
            completed_at: `2026-12-${day}T10:00:00.000Z`,
          })
        );
      }
    });
    const result = generatePatterns({ tasks, now: NOW, timeZone: 'UTC' });
    expect(result.patterns).toHaveLength(5);
    for (let i = 1; i < result.patterns.length; i++) {
      expect(result.patterns[i - 1].score).toBeGreaterThanOrEqual(result.patterns[i].score);
    }
  });
});

describe('pattern decisions and archive', () => {
  const tasks = [
    task({ id: '1', text: 'Site visit at Matakana', actual_mins: 100, estimate_mins: 60, completed_at: '2026-12-01T10:00:00.000Z' }),
    task({ id: '2', text: 'Site visit at Matakana', actual_mins: 100, estimate_mins: 60, completed_at: '2026-12-05T10:00:00.000Z' }),
    task({ id: '3', text: 'Site visit at Matakana', actual_mins: 100, estimate_mins: 60, completed_at: '2026-12-09T10:00:00.000Z' }),
  ];

  it('moves a dismissed pattern to the quiet archive and keeps its claim', () => {
    const base = generatePatterns({ tasks, now: NOW, timeZone: 'UTC' });
    const actions: PatternActionRow[] = base.patterns.map((card, index) => ({
      id: `a${index}`,
      pattern_key: card.id,
      kind: 'dismissed',
      label: card.label,
      summary: 'Hidden from Patterns.',
      payload: { claim: card.claim, consequence: card.consequence },
      active: true,
    }));
    const result = generatePatterns({ tasks, actions, now: NOW, timeZone: 'UTC' });
    expect(result.patterns).toHaveLength(0);
    expect(result.archive).toHaveLength(base.patterns.length);
    expect(result.archive[0].claim).toBe(base.patterns[0].claim);
    expect(result.archive[0].action.id).toBe('a0');
  });

  it('marks a card as applied when a standing duration rule exists', () => {
    const base = generatePatterns({ tasks, now: NOW, timeZone: 'UTC' });
    const card = base.patterns[0];
    const row: PatternActionRow = {
      id: 'rule-1',
      pattern_key: card.id,
      kind: 'duration_rule',
      label: card.label,
      summary: 'Capture now offers 1h 40m for site visit.',
      payload: { tokens: ['site', 'visit'], mins: 100 },
      active: true,
    };
    const result = generatePatterns({ tasks, actions: [row], now: NOW, timeZone: 'UTC' });
    expect(result.patterns[0].applied?.actionId).toBe('rule-1');
    expect(result.patterns[0].applied?.summary).toMatch(/Capture now offers/);
    expect(durationRulesFromActions([row])).toEqual([
      { id: 'rule-1', label: 'site visit', tokens: ['site', 'visit'], mins: 100 },
    ]);
  });
});

describe('owner-shaped history (many completed tasks, mostly untimed)', () => {
  function untimed(overrides: Partial<PatternTask> & { id: string; text: string }): PatternTask {
    return {
      status: 'done',
      source: 'planned',
      estimate_mins: 45,
      logged_mins: 0,
      actual_mins: null,
      actual_source: null,
      started_at: null,
      created_at: null,
      completed_at: '2026-12-10T10:00:00.000Z',
      surface_date: null,
      location_text: null,
      job_id: null,
      ...overrides,
    };
  }

  it('finds up to five useful patterns from untimed history across several signal classes', () => {
    const tasks: PatternTask[] = [];

    // Six measured "Check qs" tasks: 55m real vs 30m planned.
    const checkDays = ['2026-11-03', '2026-11-07', '2026-11-11', '2026-11-15', '2026-11-19', '2026-11-23'];
    checkDays.forEach((day, i) => {
      tasks.push(
        task({
          id: `check-${i}`,
          text: i % 2 === 0 ? 'Check qs' : 'check qs for job',
          estimate_mins: 30,
          actual_mins: 55,
          actual_source: 'measured',
          created_at: `${day}T09:00:00.000Z`,
          completed_at: `${day}T10:00:00.000Z`,
        })
      );
    });

    // Eight untimed site visits to Herald Island, same-day add to tick-off,
    // on Tuesdays. Titles vary and two spellings differ in case and wording.
    const tuesdays = [
      '2026-11-03', '2026-11-10', '2026-11-17', '2026-11-24',
      '2026-12-01', '2026-12-08', '2026-12-15', '2026-12-22',
    ];
    tuesdays.forEach((day, i) => {
      tasks.push(
        untimed({
          id: `herald-${i}`,
          text: i % 2 === 0 ? 'Herald Island site visit' : 'Site visit at Herald Island',
          location_text: i % 2 === 0 ? null : 'Herald Island',
          estimate_mins: 45,
          created_at: `${day}T08:00:00.000Z`,
          completed_at: `${day}T10:00:00.000Z`,
        })
      );
    });

    // Six untimed invoices planned for one day and ticked off the next.
    const carryDays = [
      ['2026-11-02', '2026-11-03'], ['2026-11-09', '2026-11-10'], ['2026-11-16', '2026-11-17'],
      ['2026-11-23', '2026-11-24'], ['2026-11-30', '2026-12-01'], ['2026-12-07', '2026-12-08'],
    ];
    carryDays.forEach(([planned, done], i) => {
      tasks.push(
        untimed({
          id: `invoice-${i}`,
          text: `Chase invoice 20${40 + i}`,
          estimate_mins: 15,
          surface_date: planned,
          created_at: `${planned}T15:00:00.000Z`,
          completed_at: `${done}T11:00:00.000Z`,
        })
      );
    });

    // One-off noise: 200 distinct untimed tasks that should never make a card.
    for (let i = 0; i < 200; i += 1) {
      tasks.push(
        untimed({
          id: `noise-${i}`,
          text: `unique oddment ${i} ${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + (i % 23))}`,
          estimate_mins: 15,
          created_at: `2026-10-${String(1 + (i % 20)).padStart(2, '0')}T09:00:00.000Z`,
          completed_at: `2026-10-${String(1 + (i % 20)).padStart(2, '0')}T10:00:00.000Z`,
        })
      );
    }

    const meetings: PatternMeeting[] = tuesdays.map((day, i) => ({
      id: `inspection-${i}`,
      text: 'Roof inspection',
      duration_mins: 45,
      start_time: `${day}T09:00:00.000Z`,
      status: 'completed',
      kind: 'inspection',
      created_at: `${day}T09:00:00.000Z`,
    }));

    const result = generatePatterns({
      tasks,
      meetings,
      now: '2026-12-26T12:00:00.000Z',
      timeZone: 'UTC',
    });

    expect(result.patterns.length).toBeGreaterThanOrEqual(4);
    expect(result.patterns.length).toBeLessThanOrEqual(5);
    const kinds = new Set(result.patterns.map((p) => p.kind));
    expect(kinds.size).toBeGreaterThanOrEqual(3);
    expect(kinds.has('duration')).toBe(true);
    expect(kinds.has('weekday')).toBe(true);
    expect(kinds.has('meeting')).toBe(true);
    expect(result.patterns.map((p) => p.claim).join(' ')).toMatch(/Check qs takes about 55m/);
    expect(result.patterns.map((p) => p.claim).join(' ')).toMatch(/Most of your inspections start at 9am on Tuesdays/);
    expect(result.patterns.map((p) => p.claim).join(' ')).toMatch(/Herald Island/);
    for (const card of result.patterns) {
      expect(card.count).toBeGreaterThanOrEqual(3);
      expect(card.examples.length).toBeGreaterThan(0);
      expect(card.examples.every((example) => /^\d{1,2} \w{3}/.test(example.dateLabel))).toBe(true);
      expect(card.firstSeen).toBeTruthy();
      expect(card.lastSeen).toBeTruthy();
    }
  });

  it('learns a reschedule pattern from planned day versus completed day', () => {
    const pairs = [
      ['2026-11-02', '2026-11-03'], ['2026-11-09', '2026-11-10'], ['2026-11-16', '2026-11-17'],
      ['2026-11-23', '2026-11-24'], ['2026-11-30', '2026-12-01'], ['2026-12-07', '2026-12-08'],
    ];
    const tasks = pairs.map(([planned, done], i) =>
      untimed({
        id: `inv-${i}`,
        text: `Chase invoice 20${40 + i}`,
        estimate_mins: 15,
        surface_date: planned,
        created_at: `${planned}T15:00:00.000Z`,
        completed_at: `${done}T11:00:00.000Z`,
      })
    );
    const result = generatePatterns({ tasks, now: NOW, timeZone: 'UTC' });
    const carry = result.patterns.find((p) => p.kind === 'carry');
    expect(carry).toBeTruthy();
    expect(carry!.claim).toBe('Chase invoice usually slips past the day you plan it for.');
    expect(carry!.count).toBe(6);
    expect(carry!.examples[0].meta).toMatch(/planned .* · done/);
    expect(carry!.action.kind).toBe('weekday_task');
  });

  it('recognises clients and places from job links, not exact titles', () => {
    const jobs = [
      {
        id: 'job-1',
        name: 'Ashworth kitchen refit',
        client: 'Ashworth',
        location_text: '14 Kauri Road, Matakana',
      },
    ];
    const tasks = [
      'Fit new bench top at 14 Kauri Road',
      'Second fix for the kitchen',
      'Hang cupboard doors and trim',
      'Seal the new bench top',
    ].map((text, i) =>
      task({
        id: `job-task-${i}`,
        text,
        job_id: 'job-1',
        actual_mins: 180,
        estimate_mins: 60,
        completed_at: `2026-12-0${i + 1}T10:00:00.000Z`,
      })
    );
    const result = generatePatterns({ tasks, jobs, now: NOW, timeZone: 'UTC' });
    const claims = result.patterns.map((p) => p.claim);
    expect(claims).toContain('Work at Kauri takes about 3h.');
    expect(claims).toContain('Work for Ashworth takes about 3h.');
  });

  it('recognises Herald Island variants as one place instead of splitting them', () => {
    const tasks: PatternTask[] = [
      task({ id: '1', text: 'Herald Island site visit', actual_mins: 180, estimate_mins: 60, completed_at: '2026-12-01T10:00:00.000Z' }),
      task({ id: '2', text: 'herald island', actual_mins: 175, estimate_mins: 60, completed_at: '2026-12-05T10:00:00.000Z' }),
      task({ id: '3', text: 'Site visit at Herald Island', actual_mins: 180, estimate_mins: 60, completed_at: '2026-12-09T10:00:00.000Z' }),
      task({ id: '4', text: 'Herald Island site visit', actual_mins: 190, estimate_mins: 60, completed_at: '2026-12-13T10:00:00.000Z' }),
    ];
    const result = generatePatterns({ tasks, now: NOW, timeZone: 'UTC' });
    const place = result.patterns.find((p) => p.kind === 'place');
    expect(place).toBeTruthy();
    expect(place!.claim).toBe('Work at Herald Island takes about 3h.');
    expect(place!.count).toBe(4);
    expect(place!.label).toBe('herald island');
  });

  it('uses prediction history when task timers were never used, ignoring inferred minutes', () => {
    const days = ['2026-12-01', '2026-12-04', '2026-12-07', '2026-12-10'];
    const tasks = days.map((day, i) =>
      untimed({
        id: `order-${i}`,
        text: 'Order materials',
        estimate_mins: 30,
        created_at: `${day}T08:00:00.000Z`,
        completed_at: `${day}T08:30:00.000Z`,
      })
    );
    const predictions = days.map((day, i) => ({
      id: `p-${i}`,
      task_text: 'Order materials for site',
      cluster_label: 'order materials',
      estimated_mins: 30,
      suggested_mins: 30,
      actual_mins: 80,
      actual_source: 'measured',
      completed_at: `${day}T09:00:00.000Z`,
    }));
    // A lifecycle-only row must not be counted as a measurement.
    predictions.push({
      id: 'p-lifecycle',
      task_text: 'Order materials for site',
      cluster_label: 'order materials',
      estimated_mins: 30,
      suggested_mins: 30,
      actual_mins: 400,
      actual_source: 'lifecycle',
      completed_at: '2026-12-11T09:00:00.000Z',
    });
    const result = generatePatterns({ tasks, predictions, now: NOW, timeZone: 'UTC' });
    const duration = result.patterns.find(
      (p) => p.kind === 'duration' && /Order materials/.test(p.claim)
    );
    expect(duration).toBeTruthy();
    expect(duration!.count).toBe(4);
    expect(duration!.claim).toMatch(/takes about 1h 20m, not the 30m your estimates allow/);
    expect(duration!.action.kind).toBe('duration_rule');
  });

  it('still rejects noise: one-off tasks and weak gaps make no pattern and no near-miss', () => {
    const tasks: PatternTask[] = [];
    for (let i = 0; i < 40; i += 1) {
      tasks.push(
        untimed({
          id: `n-${i}`,
          text: `Misc item ${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + ((i * 7) % 26))}`,
          estimate_mins: 15,
          created_at: `2026-12-${String(1 + (i % 20)).padStart(2, '0')}T09:00:00.000Z`,
          completed_at: `2026-12-${String(1 + (i % 20)).padStart(2, '0')}T09:20:00.000Z`,
        })
      );
    }
    // A two-example kind with a big gap is not strong enough and is not teased.
    tasks.push(task({ id: 't1', text: 'timer', actual_mins: 99, estimate_mins: 15, completed_at: '2026-12-01T10:00:00.000Z' }));
    tasks.push(task({ id: 't2', text: 'timer', actual_mins: 101, estimate_mins: 15, completed_at: '2026-12-04T10:00:00.000Z' }));
    // A third kind with no real gap is also rejected.
    ['2026-12-02', '2026-12-05', '2026-12-08', '2026-12-11'].forEach((day, i) => {
      tasks.push(
        task({ id: `g-${i}`, text: 'Check gauge', actual_mins: 31, estimate_mins: 30, completed_at: `${day}T10:00:00.000Z` })
      );
    });
    const result = generatePatterns({ tasks, now: NOW, timeZone: 'UTC' });
    expect(result.patterns).toHaveLength(0);
    expect(result.waiting).toHaveLength(0);
  });
});

describe('standing duration rule matching', () => {
  it('matches a rule by its tokens and ignores unrelated tasks', () => {
    const rules = durationRulesFromActions([
      {
        id: 'r1',
        pattern_key: 'duration:site-visit',
        kind: 'duration_rule',
        label: 'site visit',
        summary: '',
        payload: { tokens: ['site', 'visit'], mins: 240 },
        active: true,
      },
    ]);
    expect(matchDurationRule('Site visit at Matakana', null, rules)?.mins).toBe(240);
    expect(matchDurationRule('Chase invoice 2038', null, rules)).toBeNull();
  });
});
