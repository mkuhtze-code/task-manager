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
  it('waits for three timed examples before it shows a duration pattern', () => {
    const result = generatePatterns({
      tasks: [
        task({ id: '1', text: 'Site visit at Matakana', actual_mins: 100, completed_at: '2026-12-01T10:00:00.000Z' }),
        task({ id: '2', text: 'Site visit at Bramble', actual_mins: 102, completed_at: '2026-12-05T10:00:00.000Z' }),
      ],
      now: NOW,
    });
    expect(result.patterns).toHaveLength(0);
    expect(result.waiting.join(' ')).toMatch(/site visit/i);
    expect(result.waiting.join(' ')).toMatch(/needs 3/i);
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
