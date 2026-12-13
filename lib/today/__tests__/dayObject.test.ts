import { describe, expect, it } from 'vitest';
import { deriveDayObjectSegments, inferredDayPartMinute, isDayAnchorWorkRow, taskMinute } from '@/lib/today/dayObject';
import type { LiveDayPlan } from '@/lib/thinking/v3/liveDay';

function row(time: string | null, remainingForThis: number, id = time ?? 'flex', timeRole = 'act', estimateMins = remainingForThis) {
  return { task: { id, intended_time: time, time_role: timeRole, estimate_mins: estimateMins }, remainingForThis };
}

describe('Today day-object segmentation', () => {
  it('recognises long untimed event work as an all-day anchor, not an unplaced row', () => {
    const anchor = row(null, 480, 'mellons-tools', 'event', 480);
    expect(isDayAnchorWorkRow(anchor)).toBe(true);
    expect(isDayAnchorWorkRow(row('09:00', 480, 'timed-event', 'event', 480))).toBe(false);
    expect(isDayAnchorWorkRow(row('24:00', 480, 'invalid-event-time', 'event', 480))).toBe(false);
    expect(isDayAnchorWorkRow(row(null, 90, 'short-event', 'event', 90))).toBe(false);
    expect(isDayAnchorWorkRow(row(null, 480, 'flexible-task', 'act', 480))).toBe(false);
    expect(deriveDayObjectSegments([anchor], [], 0, undefined, '2026-11-26').some((segment) => segment.id === 'unplaced')).toBe(false);
  });
  it('parses only valid 24-hour clock times', () => {
    expect(taskMinute('00:00')).toBe(0);
    expect(taskMinute('06:00')).toBe(360);
    expect(taskMinute('23:59')).toBe(1439);
    expect(taskMinute('24:00')).toBeNull();
    expect(taskMinute('9:60')).toBeNull();
    expect(taskMinute('9am')).toBeNull();
    expect(taskMinute(null)).toBeNull();
  });

  it('keeps the five time segments and does not invent a Flexible catch-all', () => {
    const segments = deriveDayObjectSegments([row('08:00', 20, 'timed')]);
    expect(segments.map((segment) => segment.id)).toEqual([
      'overnight', 'morning', 'midday', 'afternoon', 'evening',
    ]);
  });

  it('projects engine-approved untimed work into its real free-window segment', () => {
    const plan = {
      fitsIds: ['planned'],
      byId: { planned: { projectedStartMs: new Date(2026, 10, 5, 9, 30).getTime(), estimatedRemainingMins: 22 } },
      sequence: { carryIds: [] },
    } as unknown as LiveDayPlan;
    const segments = deriveDayObjectSegments([row(null, 35, 'planned')], [], 0, plan);
    expect(segments.find((segment) => segment.id === 'morning')?.rows.map((item) => item.task.id)).toEqual(['planned']);
    expect(segments.find((segment) => segment.id === 'morning')?.loadMins).toBe(22);
    expect(segments.some((segment) => segment.id === 'unplaced')).toBe(false);
  });

  it('uses a learned day-part when geometry cannot pack the task', () => {
    const plan = {
      fitsIds: [],
      byId: {
        learned: {
          fit: 'strong',
          preferredDayPart: 'morning',
          projectedStartMs: null,
        },
      },
      sequence: { carryIds: [] },
    } as unknown as LiveDayPlan;
    const segments = deriveDayObjectSegments([row(null, 45, 'learned')], [], 0, plan, '2026-11-26');
    expect(segments.find((segment) => segment.id === 'morning')?.rows.map((item) => item.task.id)).toEqual(['learned']);
    expect(segments.some((segment) => segment.id === 'later')).toBe(false);
  });

  it('keeps high same-day-fit work in placement exceptions when no free block exists', () => {
    const plan = {
      fitsIds: [],
      byId: {
        sameDay: {
          fit: 'strong',
          preferredDayPart: null,
          inWindow: false,
          projectedStartMs: null,
        },
      },
      sequence: { carryIds: [] },
    } as unknown as LiveDayPlan;
    const segments = deriveDayObjectSegments([row(null, 75, 'sameDay')], [], 0, plan, '2026-11-26');
    expect(segments.find((segment) => segment.id === 'unplaced')?.rows.map((item) => item.task.id)).toEqual(['sameDay']);
    expect(segments.some((segment) => segment.id === 'later')).toBe(false);
  });

  it('keeps carry, likely-later, blocked and unplaced work distinct', () => {
    const plan = {
      fitsIds: [],
      byId: { carry: { fit: 'carry_safe' }, later: { fit: 'poor' }, blocked: { fit: 'blocked' }, unresolved: { fit: 'unknown' } },
      sequence: { carryIds: ['carry', 'later'] },
    } as unknown as LiveDayPlan;
    const segments = deriveDayObjectSegments([
      { task: { id: 'carry', intended_time: null, job_id: 'job-1' }, remainingForThis: 45 },
      { task: { id: 'later', intended_time: null, job_id: 'job-2' }, remainingForThis: 30 },
      row(null, 20, 'blocked'), row(null, 15, 'unresolved'),
    ], [], 0, plan);
    expect(segments.filter((segment) => segment.rows.length).map((segment) => [segment.id, segment.rows.map((item) => item.task.id)])).toEqual([
      ['carry', ['carry']], ['later', ['later']],
      ['blocked', ['blocked']], ['unplaced', ['unresolved']],
    ]);
  });

  it('puts a carried task in Can move, not a learned time period', () => {
    const plan = {
      fitsIds: [],
      byId: { carried: { fit: 'carry_safe', preferredDayPart: 'morning', projectedStartMs: null } },
      sequence: { carryIds: ['carried'] },
    } as unknown as LiveDayPlan;
    const segments = deriveDayObjectSegments([row(null, 30, 'carried')], [], 0, plan, '2026-11-26');

    expect(segments.find((segment) => segment.id === 'morning')?.rows).toEqual([]);
    expect(segments.find((segment) => segment.id === 'carry')?.rows.map((item) => item.task.id)).toEqual(['carried']);
  });

  it('does not treat a carry_safe fit alone as a carried task', () => {
    const plan = {
      fitsIds: [],
      byId: { inferred: { fit: 'carry_safe', durationKnown: false, preferredDayPart: null, projectedStartMs: null } },
      sequence: { carryIds: [] },
    } as unknown as LiveDayPlan;
    const segments = deriveDayObjectSegments([row(null, 15, 'inferred')], [], 0, plan, '2026-11-26');

    expect(segments.some((segment) => segment.id === 'carry')).toBe(false);
    expect(segments.find((segment) => segment.id === 'unplaced')?.rows.map((item) => item.task.id)).toEqual(['inferred']);
  });

  it('places clock-time boundaries into the correct segment', () => {
    const segments = deriveDayObjectSegments([
      row('00:00', 5, 'overnight-start'),
      row('05:59', 10, 'overnight-end'),
      row('06:00', 20, 'morning-start'),
      row('11:59', 30, 'morning-end'),
      row('12:00', 40, 'midday-start'),
      row('15:00', 50, 'afternoon-start'),
      row('18:00', 60, 'evening-start'),
      row('23:59', 70, 'evening-end'),
      row('24:00', 80, 'invalid'),
      row(null, 90, 'untimed'),
    ]);
    expect(segments.map((segment) => [segment.id, segment.rows.map((item) => item.task.id)])).toEqual([
      ['overnight', ['overnight-start', 'overnight-end']],
      ['morning', ['morning-start', 'morning-end']],
      ['midday', ['midday-start']],
      ['afternoon', ['afternoon-start']],
      ['evening', ['evening-start', 'evening-end']],
      ['unplaced', ['invalid', 'untimed']],
    ]);
  });

  it('infers only explicit day-part language and places it in the matching period', () => {
    const task = { task: { id: 'afternoon', text: 'Call the supplier this afternoon', intended_time: null }, remainingForThis: 25 };
    expect(inferredDayPartMinute(task)).toBe(900);
    const segments = deriveDayObjectSegments([task], [], 0, undefined, '2026-11-26');
    expect(segments.find((segment) => segment.id === 'afternoon')?.rows.map((item) => item.task.id)).toEqual(['afternoon']);
    expect(segments.some((segment) => segment.id === 'unplaced')).toBe(false);
  });

  it('infers a period from original captured wording without persisting a fabricated clock time', () => {
    const task = {
      task: { id: 'captured-afternoon', text: 'Call supplier', original_input: 'Call supplier this afternoon', intended_time: null },
      remainingForThis: 25,
    };
    expect(inferredDayPartMinute(task)).toBe(900);
    expect(task.task.intended_time).toBeNull();
    expect(inferredDayPartMinute({
      task: { id: 'conditional', text: 'Call after approval', original_input: 'Call this afternoon if approved', intended_time: null, time_role: 'conditional' },
      remainingForThis: 25,
    })).toBeNull();
    const conditionalSegments = deriveDayObjectSegments([{
      task: { id: 'conditional', text: 'Call after approval', original_input: 'Call this afternoon if approved', intended_time: null, time_role: 'conditional' },
      remainingForThis: 25,
    }], [], 0, undefined, '2026-11-26');
    expect(conditionalSegments.find((segment) => segment.id === 'waiting')?.rows.map((item) => item.task.id)).toEqual(['conditional']);
    expect(conditionalSegments.filter((segment) => ['overnight', 'morning', 'midday', 'afternoon', 'evening'].includes(segment.id)).flatMap((segment) => segment.rows)).toEqual([]);
  });

  it('gives a ready linked follow-up a place in the day and keeps a waiting one in Waiting', () => {
    const plan = {
      fitsIds: ['ready'],
      byId: { ready: { projectedStartMs: new Date(2026, 10, 26, 10, 0).getTime(), estimatedRemainingMins: 30 } },
      sequence: { carryIds: [] },
    } as unknown as LiveDayPlan;
    const segments = deriveDayObjectSegments([
      { task: { id: 'ready', intended_time: null, time_role: 'conditional', depends_on_ready: true }, remainingForThis: 30 },
      { task: { id: 'waiting', intended_time: null, time_role: 'conditional', depends_on_ready: false }, remainingForThis: 20 },
    ], [], 0, plan, '2026-11-26');

    expect(segments.find((segment) => segment.id === 'morning')?.rows.map((item) => item.task.id)).toEqual(['ready']);
    expect(segments.find((segment) => segment.id === 'morning')?.loadMins).toBe(30);
    expect(segments.find((segment) => segment.id === 'waiting')?.rows.map((item) => item.task.id)).toEqual(['waiting']);
  });

  it('does not treat job or place context as a placement decision', () => {
    const task = { task: { id: 'site', text: 'Measure the wall', intended_time: null, job_id: 'job-1', location_text: 'Mellons Bay' }, remainingForThis: 90 };
    const segments = deriveDayObjectSegments([task], [], 0, undefined, '2026-11-26');
    expect(segments.find((segment) => segment.id === 'unplaced')?.rows.map((item) => item.task.id)).toEqual(['site']);
    expect(segments.some((segment) => segment.id === 'flexible')).toBe(false);
  });

  it('does not keep a prior day clock time as a live slot after carry-forward', () => {
    const carried = row('carried', { intended_time: '14:00', surface_date: '2026-12-01' });
    const segments = deriveDayObjectSegments([carried], [], 0, undefined, '2026-12-02');
    expect(segments.find((segment) => segment.id === 'afternoon')?.rows.map((item) => item.task.id)).toEqual([]);
    expect(segments.find((segment) => segment.id === 'unplaced')?.rows.map((item) => item.task.id)).toEqual(['carried']);
  });

  it('keeps future-due reminders visible outside today capacity and placement exceptions', () => {
    const reminder = {
      task: { id: 'reminder', intended_time: null, due_date: '2026-11-28', surface_date: null },
      remainingForThis: 60,
    };
    const segments = deriveDayObjectSegments([reminder], [], 0, undefined, '2026-11-26');
    expect(segments.find((segment) => segment.id === 'future_due')?.rows.map((item) => item.task.id)).toEqual(['reminder']);
    expect(segments.find((segment) => segment.id === 'future_due')?.loadMins).toBe(0);
    expect(segments.some((segment) => segment.id === 'unplaced')).toBe(false);
    expect(segments.flatMap((segment) => segment.rows).filter((item) => item.task.id === 'reminder')).toHaveLength(1);
  });

  it('keeps a task explicitly surfaced on another future date off the viewed day', () => {
    const task = { task: { id: 'tomorrow', intended_time: null, surface_date: '2026-11-27' }, remainingForThis: 30 };
    const segments = deriveDayObjectSegments([task], [], 0, undefined, '2026-11-26');
    expect(segments.flatMap((segment) => segment.rows).map((item) => item.task.id)).toEqual([]);
  });

  it('keeps a cross-midnight commitment that overlaps the viewed day in Overnight', () => {
    const commitment = { id: 'overnight-meeting', title: 'Late call', start_at: '2026-11-25T23:30:00', end_at: '2026-11-26T01:00:00', all_day: false };
    const segments = deriveDayObjectSegments([], [commitment], 0, undefined, '2026-11-26');
    expect(segments.find((segment) => segment.id === 'overnight')?.commitments.map((item) => item.id)).toEqual(['overnight-meeting']);
    expect(segments.find((segment) => segment.id === 'overnight')?.loadMins).toBe(60);
  });

  it('sends malformed commitment ranges to Needs placement instead of silently losing them', () => {
    const commitment = { id: 'bad-range', title: 'Broken meeting', start_at: '2026-11-26T10:00:00', end_at: '2026-11-26T09:00:00', all_day: false };
    const segments = deriveDayObjectSegments([], [commitment], 0, undefined, '2026-11-26');
    expect(segments.find((segment) => segment.id === 'unplaced')?.commitments.map((item) => item.id)).toEqual(['bad-range']);
  });

  it('weights segment load by planned remaining minutes, not row count', () => {
    const segments = deriveDayObjectSegments([
      row('08:00', 150, 'long'),
      row('10:00', 15, 'short'),
      row(null, 60, 'flex'),
    ]);
    expect(segments.find((segment) => segment.id === 'morning')?.loadMins).toBe(165);
    expect(segments.find((segment) => segment.id === 'unplaced')?.loadMins).toBe(60);
  });

  it('does not report negative or non-finite remaining estimates as load', () => {
    expect(deriveDayObjectSegments([row('08:00', -5), row('09:00', Number.NaN)]).find((segment) => segment.id === 'morning')?.loadMins).toBe(0);
  });

  it('includes route legs in the structural load of their stop segment', () => {
    const base = row('10:00', 30, 'stop');
    const located = {
      ...base,
      isLocated: true,
      locatedIdx: 0,
      task: { ...base.task, drive_mins_to_next: 20 },
    };
    expect(deriveDayObjectSegments([located], [], 15).find((segment) => segment.id === 'morning')?.loadMins).toBe(65);
  });

  it('places timed commitments into the same segments and includes their duration in structural load', () => {
    const segments = deriveDayObjectSegments(
      [row('10:00', 30, 'task')],
      [
        { id: 'meeting', title: 'Review', start_at: '2026-11-04T10:30:00', end_at: '2026-11-04T11:15:00', all_day: false },
        { id: 'holiday', title: 'Holiday', start_at: '2026-11-04T00:00:00', end_at: '2026-11-04T23:59:00', all_day: true },
      ],
      0,
      undefined,
      '2026-11-04',
    );
    const morning = segments.find((segment) => segment.id === 'morning');
    expect(morning?.commitments.map((item) => item.id)).toEqual(['meeting']);
    expect(morning?.loadMins).toBe(75);
    expect(segments.find((segment) => segment.id === 'overnight')?.commitments).toEqual([]);
  });
});

describe('Today day-object contextual follow-ups', () => {
  it('gives encounter-triggered follow-ups a Waiting for a trigger home without adding capacity', () => {
    const segments = deriveDayObjectSegments([
      {
        task: {
          id: 'james',
          intended_time: '14:00',
          time_role: 'conditional',
          trigger_condition: 'when I next see James',
          drive_mins_to_next: 45,
        },
        remainingForThis: 60,
        isLocated: true,
        locatedIdx: 0,
      },
      row(null, 20, 'unplaced'),
    ], [], 30);

    expect(segments.some((segment) => segment.id === 'waiting')).toBe(true);
    expect(segments.find((segment) => segment.id === 'waiting')?.rows.map((item) => item.task.id)).toEqual(['james']);
    expect(segments.find((segment) => segment.id === 'unplaced')?.rows.map((item) => item.task.id)).toEqual(['unplaced']);
    expect(segments.find((segment) => segment.id === 'unplaced')?.loadMins).toBe(20);
  });


  it('keeps untimed meetings visible without calling them placement failures', () => {
    const meeting = {
      id: 'meeting-untimed',
      title: 'Phone call',
      start_at: '2026-11-26T12:00:00',
      end_at: '2026-11-26T12:00:00',
      all_day: false,
      href: '/meetings/meeting-untimed',
      kind: 'meeting' as const,
      scheduled: false,
    };
    const segments = deriveDayObjectSegments([], [meeting], 0, undefined, '2026-11-26');
    expect(segments.find((segment) => segment.id === 'untimed')?.commitments).toEqual([meeting]);
    expect(segments.some((segment) => segment.id === 'unplaced')).toBe(false);
  });

  it('places a fixed-time Travel stop without a duration at its real clock, without reserving invented minutes', () => {
    const stop = {
      id: 'travel-point',
      title: 'Collect keys',
      start_at: '2026-11-26T10:15:00',
      end_at: '2026-11-26T10:15:00',
      all_day: false,
      href: '/travel/trip-1',
      kind: 'travel' as const,
      scheduled: true,
    };
    const segments = deriveDayObjectSegments([], [stop], 0, undefined, '2026-11-26');
    expect(segments.find((segment) => segment.id === 'morning')?.commitments).toEqual([stop]);
    expect(segments.find((segment) => segment.id === 'morning')?.loadMins).toBe(0);
    expect(segments.some((segment) => segment.id === 'travel')).toBe(false);
  });

  it('keeps untimed Travel stops visible in a distinct Travel lane', () => {
    const stop = {
      id: 'travel-stop',
      title: 'Pick up materials',
      start_at: '2026-11-26T12:00:00',
      end_at: '2026-11-26T12:00:00',
      all_day: false,
      href: '/travel/trip-1',
      kind: 'travel' as const,
      detail: 'East Tamaki',
    };
    const segments = deriveDayObjectSegments([], [stop], 0, undefined, '2026-11-26');
    expect(segments.find((segment) => segment.id === 'travel')?.commitments).toEqual([stop]);
    expect(segments.some((segment) => segment.id === 'unplaced')).toBe(false);
  });

});


describe('grounded work placement precedence', () => {
  it('does not let job/place grounding mask learned carry, defer or blocked dispositions', () => {
    const rows = [
      { task: { id: 'job-carry', intended_time: null, job_id: 'job-1' }, remainingForThis: 30 },
      { task: { id: 'place-poor', intended_time: null, location_text: 'Mellons Bay' }, remainingForThis: 30 },
      { task: { id: 'job-blocked', intended_time: null, job_id: 'job-2', location_text: 'Harbour View' }, remainingForThis: 30 },
      { task: { id: 'unknown', intended_time: null }, remainingForThis: 30 },
    ];
    const plan = {
      fitsIds: [],
      byId: {
        'job-carry': { fit: 'carry_safe' },
        'place-poor': { fit: 'poor' },
        'job-blocked': { fit: 'blocked' },
        unknown: { fit: 'unknown' },
      },
      sequence: { carryIds: ['job-carry'] },
    } as unknown as LiveDayPlan;
    const segments = deriveDayObjectSegments(rows, [], 0, plan, '2026-11-26');
    expect(segments.find((segment) => segment.id === 'carry')?.rows.map((row) => row.task.id)).toEqual(['job-carry']);
    expect(segments.find((segment) => segment.id === 'later')?.rows.map((row) => row.task.id)).toEqual(['place-poor']);
    expect(segments.find((segment) => segment.id === 'blocked')?.rows.map((row) => row.task.id)).toEqual(['job-blocked']);
    expect(segments.find((segment) => segment.id === 'unplaced')?.rows.map((row) => row.task.id)).toEqual(['unknown']);
  });
});
