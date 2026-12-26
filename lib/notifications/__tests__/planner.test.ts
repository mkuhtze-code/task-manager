import { describe, expect, it } from 'vitest';
import {
  activeKeysForEntity,
  dateAtLocalTime,
  isQuietAt,
  localDateString,
  markCancelled,
  markSeenInApp,
  markShown,
  planNotifications,
  pruneLedger,
  quietAdjusted,
  snoozeKey,
  SNOOZE_MS,
  zonedMoment,
} from '../planner';
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  emptyLedger,
  type NotificationLedger,
  type NotificationMeeting,
  type NotificationSettings,
  type NotificationTask,
} from '../types';
import { normalizeMeetingLead, normalizeTimeString, settingsFromRow } from '../settings';

const ZONE = 'Pacific/Auckland';

function moment(day: number, hour: number, minute = 0): number {
  // December 2026 in Pacific/Auckland (NZDT, UTC+13).
  return zonedMoment(2026, 12, day, hour * 60 + minute, ZONE);
}

function settings(overrides: Partial<NotificationSettings> = {}): NotificationSettings {
  // Daily plan is off in the task/meeting/offer tests so alert lists stay
  // focused; morning plan tests turn it back on explicitly.
  return { ...DEFAULT_NOTIFICATION_SETTINGS, dailyPlan: false, ...overrides };
}

function task(overrides: Partial<NotificationTask> = {}): NotificationTask {
  return {
    id: 'task-1',
    text: 'Send quote to Sam',
    status: 'pending',
    dueToday: false,
    dueDate: null,
    surfaceDate: null,
    intendedTime: null,
    createdAtMillis: null,
    teamOfferId: null,
    teamOfferAcknowledged: false,
    ...overrides,
  };
}

function meeting(overrides: Partial<NotificationMeeting> = {}): NotificationMeeting {
  return {
    id: 'meeting-1',
    text: 'Supplier review',
    startAtMillis: null,
    durationMins: 30,
    kind: 'call',
    status: 'scheduled',
    source: 'manual',
    ...overrides,
  };
}

describe('notification settings', () => {
  it('normalizes time strings and falls back to defaults', () => {
    expect(normalizeTimeString('9:5')).toBeNull();
    expect(normalizeTimeString('09:05')).toBe('09:05');
    expect(normalizeTimeString('21:00:00')).toBe('21:00');
    expect(normalizeTimeString('24:00')).toBeNull();
    expect(normalizeMeetingLead(30)).toBe(30);
    expect(normalizeMeetingLead(7)).toBe(15);

    const parsed = settingsFromRow({
      notification_style: 'silent',
      notify_tasks: false,
      notify_meetings: undefined,
      quiet_hours_enabled: false,
      quiet_start: '22:30:00',
      quiet_end: 'bogus',
      daily_plan_time: '07:15:00',
      task_reminder_time: '08:45:00',
      meeting_reminder_mins: 60,
    });
    expect(parsed.notificationStyle).toBe('silent');
    expect(parsed.tasks).toBe(false);
    expect(parsed.meetings).toBe(true);
    expect(parsed.quietHoursEnabled).toBe(false);
    expect(parsed.quietStart).toBe('22:30');
    expect(parsed.quietEnd).toBe('07:00');
    expect(parsed.dailyPlanTime).toBe('07:15');
    expect(parsed.taskReminderTime).toBe('08:45');
    expect(parsed.meetingReminderMins).toBe(60);
    expect(settingsFromRow(null)).toEqual(DEFAULT_NOTIFICATION_SETTINGS);
  });
});

describe('quiet hours', () => {
  it('covers the overnight window and moves deferred alerts to quiet end', () => {
    const base = settings();
    expect(isQuietAt(moment(26, 22, 0), ZONE, base)).toBe(true);
    expect(isQuietAt(moment(27, 6, 30), ZONE, base)).toBe(true);
    expect(isQuietAt(moment(27, 7, 0), ZONE, base)).toBe(false);
    expect(isQuietAt(moment(26, 14, 0), ZONE, base)).toBe(false);

    expect(quietAdjusted(moment(26, 22, 0), ZONE, base)).toBe(moment(27, 7, 0));
    expect(quietAdjusted(moment(27, 6, 30), ZONE, base)).toBe(moment(27, 7, 0));
    expect(quietAdjusted(moment(26, 14, 0), ZONE, base)).toBe(moment(26, 14, 0));
  });

  it('handles a daytime quiet window and a disabled window', () => {
    const daytime = settings({ quietStart: '13:00', quietEnd: '14:00' });
    expect(quietAdjusted(moment(26, 13, 20), ZONE, daytime)).toBe(moment(26, 14, 0));
    expect(quietAdjusted(moment(26, 14, 0), ZONE, daytime)).toBe(moment(26, 14, 0));

    const off = settings({ quietHoursEnabled: false });
    expect(quietAdjusted(moment(26, 22, 0), ZONE, off)).toBe(moment(26, 22, 0));

    const equal = settings({ quietStart: '21:00', quietEnd: '21:00' });
    expect(isQuietAt(moment(26, 21, 0), ZONE, equal)).toBe(false);
  });
});

describe('task reminders', () => {
  it('reminds a task planned for a time at that time', () => {
    const t = task({ intendedTime: '14:30' });
    const plan = planNotifications(
      moment(26, 14, 30),
      ZONE,
      settings(),
      [t],
      [],
      emptyLedger()
    );
    expect(plan.alerts).toHaveLength(1);
    expect(plan.alerts[0].kind).toBe('task');
    expect(plan.alerts[0].title).toBe('Send quote to Sam');
    expect(plan.alerts[0].body).toBe('Planned for 2:30p.');
    expect(plan.alerts[0].destination).toBe('/app?task=task-1&open=1');
    expect(plan.alerts[0].actions.map((a) => a.action)).toEqual([
      'done',
      'snooze-short',
      'snooze-later',
    ]);
    // Not before the planned time.
    const early = planNotifications(
      moment(26, 14, 0),
      ZONE,
      settings(),
      [t],
      [],
      emptyLedger()
    );
    expect(early.alerts).toHaveLength(0);
  });

  it('reminds due-today tasks at their planned time or the default task time', () => {
    const withTime = planNotifications(
      moment(26, 16, 0),
      ZONE,
      settings(),
      [task({ dueToday: true, intendedTime: '16:00' })],
      [],
      emptyLedger()
    );
    expect(withTime.alerts[0].body).toBe('Due today · planned for 4p.');

    const noTime = planNotifications(
      moment(26, 9, 0),
      ZONE,
      settings(),
      [task({ dueDate: '2026-12-26' })],
      [],
      emptyLedger()
    );
    expect(noTime.alerts[0].body).toBe('Due today.');

    const early = planNotifications(
      moment(26, 8, 59),
      ZONE,
      settings(),
      [task({ dueDate: '2026-12-26' })],
      [],
      emptyLedger()
    );
    expect(early.alerts).toHaveLength(0);
  });

  it('reminds overdue tasks at the default task time and names the old date', () => {
    const plan = planNotifications(
      moment(26, 9, 0),
      ZONE,
      settings(),
      [task({ dueDate: '2026-12-23', intendedTime: '15:00' })],
      [],
      emptyLedger()
    );
    expect(plan.alerts).toHaveLength(1);
    expect(plan.alerts[0].body).toBe('Still open — was due Wed 23 Dec.');
  });

  it('ignores done tasks, future surface dates and future due dates', () => {
    const at = moment(26, 9, 0);
    const plan = planNotifications(
      at,
      ZONE,
      settings(),
      [
        task({ id: 'a', dueToday: true, status: 'done' }),
        task({ id: 'b', dueToday: true, surfaceDate: '2026-12-27' }),
        task({ id: 'c', dueDate: '2026-12-28' }),
        task({ id: 'd', dueDate: '2026-12-28', intendedTime: '09:00' }),
      ],
      [],
      emptyLedger()
    );
    expect(plan.alerts).toHaveLength(0);
  });

  it('does not fire the same task twice on the same day', () => {
    const at = moment(26, 9, 0);
    const t = task({ dueToday: true });
    const first = planNotifications(at, ZONE, settings(), [t], [], emptyLedger());
    expect(first.alerts).toHaveLength(1);
    const ledger = markShown(emptyLedger(), at, first.alerts[0]);

    // A later tick the same day stays quiet.
    const later = planNotifications(moment(26, 9, 30), ZONE, settings(), [t], [], ledger);
    expect(later.alerts).toHaveLength(0);

    // Even when an earlier day's reminder for the same task already fired
    // today (for example after a quiet-hour deferral), there is no repeat.
    const carriedLedger: NotificationLedger = {
      ...emptyLedger(),
      fired: { 'task:task-1:2026-12-25': moment(26, 7, 0) },
    };
    const carried = planNotifications(
      moment(26, 9, 0),
      ZONE,
      settings(),
      [task({ dueDate: '2026-12-25' })],
      [],
      carriedLedger
    );
    expect(carried.alerts).toHaveLength(0);

    // The next day a still-open task is reminded again.
    const tomorrow = planNotifications(
      moment(27, 9, 0),
      ZONE,
      settings(),
      [task({ dueDate: '2026-12-26' })],
      [],
      ledger
    );
    expect(tomorrow.alerts).toHaveLength(1);
    expect(tomorrow.alerts[0].key).toBe('task:task-1:2026-12-27');
  });

  it('keeps the night quiet when a task time falls in quiet hours and reminds on the next morning', () => {
    const eveningTask = task({ id: 'late', intendedTime: '22:00', dueToday: true });
    const quietTick = planNotifications(
      moment(26, 22, 5),
      ZONE,
      settings(),
      [eveningTask],
      [],
      emptyLedger()
    );
    expect(quietTick.alerts).toHaveLength(0);

    // 07:00 next morning is still outside the task schedule; nothing queued.
    const dawn = planNotifications(
      moment(27, 7, 0),
      ZONE,
      settings(),
      [eveningTask],
      [],
      emptyLedger()
    );
    expect(dawn.alerts).toHaveLength(0);

    // At the default task time the still-open task is reminded once as overdue.
    const morning = planNotifications(
      moment(27, 9, 0),
      ZONE,
      settings(),
      [task({ id: 'late', dueDate: '2026-12-26' })],
      [],
      emptyLedger()
    );
    expect(morning.alerts).toHaveLength(1);
    expect(morning.alerts[0].key).toBe('task:late:2026-12-27');
    expect(morning.alerts[0].body).toBe('Still open — was due Sat 26 Dec.');
  });
});

describe('meeting reminders', () => {
  it('reminds the configured lead time before a meeting starts', () => {
    const m = meeting({ startAtMillis: moment(26, 14, 30) });
    const plan = planNotifications(
      moment(26, 14, 15),
      ZONE,
      settings(),
      [],
      [m],
      emptyLedger()
    );
    expect(plan.alerts).toHaveLength(1);
    expect(plan.alerts[0].body).toBe('Call · 2:30p · starts in 15m');
    expect(plan.alerts[0].destination).toBe('/meetings/meeting-1');
    expect(plan.alerts[0].actions.map((a) => a.title)).toEqual([
      'Done',
      'Snooze 5m',
      'Snooze 15m',
    ]);

    const early = planNotifications(
      moment(26, 14, 10),
      ZONE,
      settings(),
      [],
      [m],
      emptyLedger()
    );
    expect(early.alerts).toHaveLength(0);
  });

  it('honours a custom lead time and skips meetings already under way', () => {
    const m = meeting({ startAtMillis: moment(26, 10, 0), kind: 'appointment' });
    const plan = planNotifications(
      moment(26, 9, 30),
      ZONE,
      settings({ meetingReminderMins: 30 }),
      [],
      [m],
      emptyLedger()
    );
    expect(plan.alerts[0].body).toBe('Appointment · 10a · starts in 30m');

    const late = planNotifications(
      moment(26, 10, 0),
      ZONE,
      settings({ meetingReminderMins: 30 }),
      [],
      [m],
      emptyLedger()
    );
    expect(late.alerts).toHaveLength(0);
  });

  it('cancels an active reminder when the meeting moves, is cancelled or is switched off', () => {
    const start = moment(26, 14, 30);
    const m = meeting({ startAtMillis: start });
    const plan = planNotifications(
      moment(26, 14, 15),
      ZONE,
      settings(),
      [],
      [m],
      emptyLedger()
    );
    const ledger = markShown(emptyLedger(), moment(26, 14, 15), plan.alerts[0]);

    // Same meeting at the same time: still valid, no duplicate, no cancel.
    const same = planNotifications(
      moment(26, 14, 16),
      ZONE,
      settings(),
      [],
      [m],
      ledger
    );
    expect(same.alerts).toHaveLength(0);
    expect(same.cancelKeys).toEqual([]);

    // Moved to 15:00: old key cancels, new reminder waits for its own time.
    const moved = meeting({ startAtMillis: moment(26, 15, 0) });
    const movedPlan = planNotifications(
      moment(26, 14, 16),
      ZONE,
      settings(),
      [],
      [moved],
      ledger
    );
    expect(movedPlan.cancelKeys).toEqual([`meeting:meeting-1:${start}`]);
    expect(movedPlan.alerts).toHaveLength(0);

    // Cancelled meeting cancels the active reminder.
    const cancelled = meeting({ startAtMillis: start, status: 'cancelled' });
    const cancelledPlan = planNotifications(
      moment(26, 14, 16),
      ZONE,
      settings(),
      [],
      [cancelled],
      ledger
    );
    expect(cancelledPlan.cancelKeys).toEqual([`meeting:meeting-1:${start}`]);

    // Switched off meetings cancels too.
    const offPlan = planNotifications(
      moment(26, 14, 16),
      ZONE,
      settings({ meetings: false }),
      [],
      [m],
      ledger
    );
    expect(offPlan.cancelKeys).toEqual([`meeting:meeting-1:${start}`]);
  });

  it('snoozes a meeting reminder, but drops it once the meeting has started', () => {
    const m = meeting({ startAtMillis: moment(26, 14, 30) });
    const at = moment(26, 14, 15);
    const first = planNotifications(at, ZONE, settings(), [], [m], emptyLedger());
    let ledger = markShown(emptyLedger(), at, first.alerts[0]);
    ledger = snoozeKey(ledger, first.alerts[0].key, at + SNOOZE_MS.meeting.short);

    const tooEarly = planNotifications(
      moment(26, 14, 19),
      ZONE,
      settings(),
      [],
      [m],
      ledger
    );
    expect(tooEarly.alerts).toHaveLength(0);

    const snoozed = planNotifications(
      moment(26, 14, 20),
      ZONE,
      settings(),
      [],
      [m],
      ledger
    );
    expect(snoozed.alerts).toHaveLength(1);
    expect(snoozed.alerts[0].body).toBe('Call · 2:30p · starts in 10m');
    const afterShow = markShown(ledger, moment(26, 14, 20), snoozed.alerts[0]);
    expect(afterShow.snoozed[m ? first.alerts[0].key : '']).toBeUndefined();

    // Snoozing to after the start drops the reminder.
    const lateSnooze = snoozeKey(
      afterShow,
      first.alerts[0].key,
      moment(26, 14, 40)
    );
    const missed = planNotifications(
      moment(26, 14, 45),
      ZONE,
      settings(),
      [],
      [m],
      lateSnooze
    );
    expect(missed.alerts).toHaveLength(0);
  });

  it('holds a meeting reminder that would land in quiet hours until quiet end', () => {
    const m = meeting({ startAtMillis: moment(27, 7, 10) });
    // Lead 15m puts the reminder at 06:55, inside 21:00-07:00 quiet hours;
    // the quiet end is 07:00, which is still before the 07:10 start.
    const quiet = planNotifications(
      moment(27, 6, 55),
      ZONE,
      settings(),
      [],
      [m],
      emptyLedger()
    );
    expect(quiet.alerts).toHaveLength(0);

    const atQuietEnd = planNotifications(
      moment(27, 7, 0),
      ZONE,
      settings(),
      [],
      [m],
      emptyLedger()
    );
    expect(atQuietEnd.alerts).toHaveLength(1);
    expect(atQuietEnd.alerts[0].body).toBe('Call · 7:10a · starts in 10m');
  });
});

describe('snoozed tasks', () => {
  it('supports the short and later options and respects quiet hours', () => {
    const t = task({ dueToday: true });
    const at = moment(26, 9, 0);
    const first = planNotifications(at, ZONE, settings(), [t], [], emptyLedger());
    const key = first.alerts[0].key;
    let ledger = markShown(emptyLedger(), at, first.alerts[0]);

    // Short snooze: 15 minutes.
    ledger = snoozeKey(ledger, key, at + SNOOZE_MS.task.short);
    const early = planNotifications(moment(26, 9, 10), ZONE, settings(), [t], [], ledger);
    expect(early.alerts).toHaveLength(0);
    expect(early.cancelKeys).toEqual([]);
    const due = planNotifications(moment(26, 9, 15), ZONE, settings(), [t], [], ledger);
    expect(due.alerts).toHaveLength(1);
    expect(due.alerts[0].key).toBe(key);
    ledger = markShown(ledger, moment(26, 9, 15), due.alerts[0]);
    expect(planNotifications(moment(26, 9, 20), ZONE, settings(), [t], [], ledger).alerts).toHaveLength(0);

    // A same-day quiet window still lets the snooze fire at quiet end.
    const daytimeQuiet = settings({ quietStart: '13:00', quietEnd: '14:00' });
    const noonTask = task({ id: 'task-3', intendedTime: '12:50', dueToday: true });
    const noonAt = moment(26, 12, 50);
    const noonFirst = planNotifications(noonAt, ZONE, daytimeQuiet, [noonTask], [], emptyLedger());
    let noonLedger = markShown(emptyLedger(), noonAt, noonFirst.alerts[0]);
    noonLedger = snoozeKey(noonLedger, noonFirst.alerts[0].key, noonAt + SNOOZE_MS.task.short);
    const held = planNotifications(
      moment(26, 13, 10),
      ZONE,
      daytimeQuiet,
      [noonTask],
      [],
      noonLedger
    );
    expect(held.alerts).toHaveLength(0);
    const afterQuiet = planNotifications(
      moment(26, 14, 0),
      ZONE,
      daytimeQuiet,
      [noonTask],
      [],
      noonLedger
    );
    expect(afterQuiet.alerts).toHaveLength(1);

    // A snooze that lands inside the overnight quiet window stays quiet
    // until the next day's normal reminder instead of buzzing at night.
    const evening = task({ id: 'task-2', intendedTime: '20:50', dueToday: true });
    const eveningAt = moment(26, 20, 50);
    const eveningFirst = planNotifications(
      eveningAt,
      ZONE,
      settings(),
      [evening],
      [],
      emptyLedger()
    );
    const eveningKey = eveningFirst.alerts[0].key;
    let eveningLedger = markShown(emptyLedger(), eveningAt, eveningFirst.alerts[0]);
    eveningLedger = snoozeKey(
      eveningLedger,
      eveningKey,
      eveningAt + SNOOZE_MS.task.later
    );
    const quiet = planNotifications(
      moment(26, 22, 0),
      ZONE,
      settings(),
      [evening],
      [],
      eveningLedger
    );
    expect(quiet.alerts).toHaveLength(0);
    const nextDay = planNotifications(
      moment(27, 9, 0),
      ZONE,
      settings(),
      [task({ id: 'task-2', dueDate: '2026-12-26' })],
      [],
      eveningLedger
    );
    expect(nextDay.alerts).toHaveLength(1);
    expect(nextDay.alerts[0].key).toBe('task:task-2:2026-12-27');
  });
});

describe('incoming work', () => {
  const offer = (overrides: Partial<NotificationTask> = {}) =>
    task({
      id: 'offer-task-1',
      text: 'Check the meter reading',
      teamOfferId: 'offer-1',
      createdAtMillis: moment(26, 11, 0),
      ...overrides,
    });

  it('fires once for a new offer shared by a teammate', () => {
    const at = moment(26, 11, 0);
    const plan = planNotifications(at, ZONE, settings(), [offer()], [], emptyLedger());
    expect(plan.alerts).toHaveLength(1);
    expect(plan.alerts[0].kind).toBe('incoming');
    expect(plan.alerts[0].title).toBe('Check the meter reading');
    expect(plan.alerts[0].body).toBe('Shared with you — tap to review.');
    expect(plan.alerts[0].actions).toEqual([]);
    const ledger = markShown(emptyLedger(), at, plan.alerts[0]);
    const again = planNotifications(
      moment(26, 12, 0),
      ZONE,
      settings(),
      [offer()],
      [],
      ledger
    );
    expect(again.alerts).toHaveLength(0);
    expect(again.cancelKeys).toEqual([]);
  });

  it('skips acknowledged offers, own tasks and old offers, and holds quiet-hours offers', () => {
    const at = moment(26, 11, 0);
    expect(
      planNotifications(
        at,
        ZONE,
        settings(),
        [
          offer({ teamOfferAcknowledged: true }),
          task({ id: 'own-1', createdAtMillis: at }),
          offer({ id: 'old', teamOfferId: 'offer-2', createdAtMillis: at - 25 * 60 * 60 * 1000 }),
        ],
        [],
        emptyLedger()
      ).alerts
    ).toHaveLength(0);

    const lateOffer = offer({
      id: 'late-offer',
      teamOfferId: 'offer-3',
      createdAtMillis: moment(26, 23, 0),
    });
    const quiet = planNotifications(
      moment(26, 23, 5),
      ZONE,
      settings(),
      [lateOffer],
      [],
      emptyLedger()
    );
    expect(quiet.alerts).toHaveLength(0);
    const morning = planNotifications(
      moment(27, 7, 0),
      ZONE,
      settings(),
      [lateOffer],
      [],
      emptyLedger()
    );
    expect(morning.alerts).toHaveLength(1);
    expect(morning.alerts[0].key).toBe('incoming:late-offer');
  });

  it('cancels an active offer alert when the offer is accepted or done', () => {
    const at = moment(26, 11, 0);
    const plan = planNotifications(at, ZONE, settings(), [offer()], [], emptyLedger());
    const ledger = markShown(emptyLedger(), at, plan.alerts[0]);
    const acknowledged = planNotifications(
      moment(26, 11, 5),
      ZONE,
      settings(),
      [offer({ teamOfferAcknowledged: true })],
      [],
      ledger
    );
    expect(acknowledged.cancelKeys).toEqual(['incoming:offer-task-1']);
  });
});

describe('morning plan', () => {
  it('summarises today at the daily plan time and fires once per day', () => {
    const at = moment(26, 8, 0);
    const tasks = [
      task({ id: 'a', dueToday: true }),
      task({ id: 'b' }),
      task({ id: 'c', status: 'done' }),
    ];
    const meetings = [meeting({ startAtMillis: moment(26, 14, 30) })];
    const dailySettings = settings({ dailyPlan: true });
    const early = planNotifications(moment(26, 7, 59), ZONE, dailySettings, tasks, meetings, emptyLedger());
    expect(early.alerts).toHaveLength(0);

    const plan = planNotifications(at, ZONE, dailySettings, tasks, meetings, emptyLedger());
    const daily = plan.alerts.find((a) => a.kind === 'daily_plan');
    expect(daily).toBeDefined();
    expect(daily!.title).toBe('Your day, in short');
    expect(daily!.body).toBe("2 open tasks on today's list · Next: Call at 2:30p.");
    expect(daily!.destination).toBe('/app');
    expect(daily!.actions).toEqual([]);

    const ledger = markShown(emptyLedger(), at, daily!);
    const again = planNotifications(
      moment(26, 8, 30),
      ZONE,
      dailySettings,
      tasks,
      meetings,
      ledger
    );
    expect(again.alerts).toHaveLength(0);
  });

  it('stays quiet on an empty day and cancels an active plan when all items are done', () => {
    const at = moment(26, 8, 0);
    const dailySettings = settings({ dailyPlan: true });
    const none = planNotifications(at, ZONE, dailySettings, [], [], emptyLedger());
    expect(none.alerts).toHaveLength(0);

    const tasks = [task({ id: 'a', dueToday: true })];
    const plan = planNotifications(at, ZONE, dailySettings, tasks, [], emptyLedger());
    const daily = plan.alerts.find((a) => a.kind === 'daily_plan')!;
    expect(daily.body).toBe("1 open task on today's list.");
    const ledger = markShown(emptyLedger(), at, daily);

    const allDone = planNotifications(
      moment(26, 10, 0),
      ZONE,
      dailySettings,
      [task({ id: 'a', dueToday: true, status: 'done' })],
      [],
      ledger
    );
    expect(allDone.cancelKeys).toContain(`daily:${localDateString(at, ZONE)}`);
  });

  it('defers the plan to quiet end when the plan time is inside quiet hours', () => {
    const quietPlan = settings({ dailyPlan: true, quietStart: '05:00', quietEnd: '08:30', dailyPlanTime: '08:00' });
    const tasks = [task({ id: 'a', dueToday: true })];
    expect(
      planNotifications(moment(26, 8, 0), ZONE, quietPlan, tasks, [], emptyLedger()).alerts
    ).toHaveLength(0);
    const later = planNotifications(
      moment(26, 8, 30),
      ZONE,
      quietPlan,
      tasks,
      [],
      emptyLedger()
    );
    expect(later.alerts).toHaveLength(1);
    expect(later.alerts[0].atMillis).toBe(moment(26, 8, 30));
  });
});

describe('ledger helpers', () => {
  it('marks seen alerts as fired without keeping a snooze', () => {
    const at = moment(26, 9, 0);
    const t = task({ dueToday: true });
    const first = planNotifications(at, ZONE, settings(), [t], [], emptyLedger());
    let ledger = snoozeKey(emptyLedger(), first.alerts[0].key, at + 15 * 60 * 1000);
    const due = planNotifications(
      moment(26, 9, 15),
      ZONE,
      settings(),
      [t],
      [],
      ledger
    );
    ledger = markSeenInApp(ledger, moment(26, 9, 15), due.alerts);
    expect(ledger.fired[due.alerts[0].key]).toBe(moment(26, 9, 15));
    expect(ledger.snoozed[due.alerts[0].key]).toBeUndefined();
    expect(
      planNotifications(moment(26, 9, 20), ZONE, settings(), [t], [], ledger).alerts
    ).toHaveLength(0);
  });

  it('cancels active keys, finds entity keys and prunes old entries', () => {
    const at = moment(26, 9, 0);
    const first = planNotifications(
      at,
      ZONE,
      settings(),
      [task({ id: 'a', dueToday: true })],
      [],
      emptyLedger()
    );
    let ledger = markShown(emptyLedger(), at, first.alerts[0]);
    expect(activeKeysForEntity(ledger, 'task', 'a')).toEqual(['task:a:2026-12-26']);
    ledger = markCancelled(ledger, ['task:a:2026-12-26']);
    expect(ledger.active).toEqual({});
    ledger = markShown(ledger, at, { ...first.alerts[0], key: 'old:key' });
    const pruned = pruneLedger(
      { ...ledger, fired: { ...ledger.fired, 'old:key': at - 20 * 24 * 60 * 60 * 1000 } },
      at
    );
    expect(pruned.fired['old:key']).toBeUndefined();
    expect(pruned.active['old:key']).toBe(at);
  });

  it('resolves local dates and moments across a day boundary', () => {
    const late = zonedMoment(2026, 12, 26, 23 * 60 + 30, ZONE);
    expect(localDateString(late, ZONE)).toBe('2026-12-26');
    expect(dateAtLocalTime('2026-12-27', '07:00', ZONE)).toBe(moment(27, 7, 0));
  });
});
