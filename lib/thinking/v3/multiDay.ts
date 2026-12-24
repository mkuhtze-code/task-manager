/**
 * Multi-day allocation horizon.
 *
 * A pure, display-only projection over configured working days. It repeatedly
 * applies the existing deterministic LiveDay planner to the remaining pool,
 * so each task is allocated at most once and later days see the work that
 * earlier days could not place. No task fields are persisted or rewritten.
 */

import type { HistoricalTask } from '@/lib/taskIntelligence';
import type { Task } from '@/lib/taskTypes';
import { getTaskReadiness } from '@/lib/taskReadiness';
import type { RuntimeObservations } from '@/lib/thinking/runtimeObservations';
import { localDateStr } from '@/lib/timeFormat';
import { buildLiveDayPlan, freeWindows, type LiveDayPlan, type LiveTaskPlan } from './liveDay';

export type MultiDayCommitment = { start: Date; end: Date };

export type MultiDayAllocationDayInput = {
  date: string;
  commitments?: MultiDayCommitment[];
  /** Capacity-only reserve for untimed meetings and travel presence. */
  reservedMins?: number;
  /** Prevent allocation when this day's external commitments are incomplete. */
  unavailableReason?: string;
};

export type MultiDayTaskAssignment = {
  taskId: string;
  date: string;
  fixed: boolean;
  projectedStartMs: number | null;
  projectedEndMs: number | null;
  durationKnown: boolean;
  reason: string;
};

export type MultiDayAllocationDay = {
  date: string;
  isWorkDay: boolean;
  availableMins: number;
  taskIds: string[];
  plan: LiveDayPlan | null;
};

export type MultiDayAllocation = {
  startDate: string;
  endDate: string;
  days: MultiDayAllocationDay[];
  assignments: Record<string, MultiDayTaskAssignment>;
  unallocatedIds: string[];
  unallocatedReasons: Record<string, string>;
};

function parseDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
}

function dateAt(date: string, clock: string): Date {
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = clock.split(':').map(Number);
  return new Date(year, month - 1, day, hour, minute, 0, 0);
}

function addDays(date: string, amount: number): string {
  const next = dateAt(date, '12:00');
  next.setDate(next.getDate() + amount);
  return localDateStr(next);
}

function validClock(value: string | null | undefined): boolean {
  if (!value || !/^\d{1,2}:\d{2}$/.test(value)) return false;
  const [hour, minute] = value.split(':').map(Number);
  return hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59;
}

function remainingFixedMins(task: Task): number {
  return Math.max(0, (task.estimate_mins || 0) - (task.logged_mins || 0));
}

/**
 * Allocates open work over a bounded horizon of local calendar days.
 *
 * surface_date is a not-before date. In the absence of surface_date, a
 * future due_date is also treated as a not-before date, matching Today's
 * existing future-reminder contract. A clock-only task is fixed to the
 * horizon's first date unless it has an explicit surface_date/due_date.
 */
export function buildMultiDayAllocation(params: {
  startDate?: string;
  now?: Date;
  horizonDays?: number;
  workDays: number[];
  workStart: string;
  workEnd: string;
  tasks: Task[];
  history: HistoricalTask[];
  runtime?: RuntimeObservations | null;
  days?: MultiDayAllocationDayInput[];
}): MultiDayAllocation {
  const now = params.now ?? new Date();
  const startDate = parseDate(params.startDate) ?? localDateStr(now);
  const horizonDays = Math.max(1, Math.min(31, Math.floor(params.horizonDays ?? 14)));
  const endDate = addDays(startDate, horizonDays - 1);
  const workDays = params.workDays.length ? new Set(params.workDays) : new Set([1, 2, 3, 4, 5]);
  const workStartMins = clockMinutes(params.workStart, 8 * 60);
  const workEndMins = clockMinutes(params.workEnd, 16 * 60);
  const dayInputs = new Map((params.days ?? []).map((day) => [day.date, day]));
  const assignments: Record<string, MultiDayTaskAssignment> = {};
  const unallocatedReasons: Record<string, string> = {};
  const dayResults: MultiDayAllocationDay[] = [];
  const remaining = new Map<string, Task>();

  for (const task of params.tasks) {
    if (task.status === 'done') continue;
    const readiness = getTaskReadiness(task);
    if (!readiness.ready) {
      unallocatedReasons[task.id] = readiness.blockedBy[0]
        ? `Waiting for: ${readiness.blockedBy[0]}`
        : 'Waiting for its contextual trigger.';
      continue;
    }
    const surfaceDate = parseDate(task.surface_date);
    const dueDate = parseDate(task.due_date);
    const fixedDate = surfaceDate ? (surfaceDate >= startDate ? surfaceDate : startDate) : (dueDate && dueDate >= startDate ? dueDate : startDate);
    if (validClock(task.intended_time) && task.time_role !== 'deadline' && !(dueDate && dueDate < startDate)) {
      assignments[task.id] = {
        taskId: task.id,
        date: fixedDate,
        fixed: true,
        projectedStartMs: null,
        projectedEndMs: null,
        durationKnown: task.estimate_mins > 0,
        reason: task.time_role === 'event' && remainingFixedMins(task) <= 0
          ? 'Kept at its recorded start; duration is unknown, so the remaining work window is protected.'
          : 'Kept at its explicitly recorded time.',
      };
      continue;
    }
    if (
      task.time_role === 'event' &&
      (task.estimate_mins || 0) >= 240
    ) {
      assignments[task.id] = {
        taskId: task.id,
        date: fixedDate,
        fixed: true,
        projectedStartMs: null,
        projectedEndMs: null,
        durationKnown: task.estimate_mins > 0,
        reason: 'Kept as an all-day work anchor.',
      };
      continue;
    }
    remaining.set(task.id, task);
  }

  for (let offset = 0; offset < horizonDays; offset++) {
    const date = addDays(startDate, offset);
    const dayStart = dateAt(date, params.workStart);
    const dayEnd = dateAt(date, params.workEnd);
    const isWorkDay = workDays.has(dayStart.getDay()) && workEndMins > workStartMins;
    const planningNow = offset === 0 && now.getTime() > dayStart.getTime() ? now : dayStart;
    const dayInput = dayInputs.get(date);
    const commitments = [...(dayInput?.commitments ?? [])];
    if (dayInput?.unavailableReason) {
      dayResults.push({ date, isWorkDay, availableMins: 0, taskIds: [], plan: null });
      continue;
    }

    // Fixed clock tasks are real commitments for the day they belong to.
    for (const task of params.tasks) {
      if (task.status === 'done' || task.time_role === 'deadline' || !validClock(task.intended_time)) continue;
      const taskDueDate = parseDate(task.due_date);
      if (taskDueDate && taskDueDate < startDate) continue;
      const taskSurfaceDate = parseDate(task.surface_date);
      const fixedDate = taskSurfaceDate ? (taskSurfaceDate >= startDate ? taskSurfaceDate : startDate) : (taskDueDate && taskDueDate >= startDate ? taskDueDate : startDate);
      if (fixedDate !== date) continue;
      const [hour, minute] = task.intended_time!.split(':').map(Number);
      const start = dateAt(date, `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`);
      const mins = remainingFixedMins(task);
      if (mins > 0) {
        commitments.push({ start, end: new Date(start.getTime() + mins * 60000) });
      } else if (task.time_role === 'event') {
        // A recorded event start with no duration must not silently overlap
        // flexible work. Protect the remaining work window rather than
        // inventing an end time or treating the event as a zero-minute task.
        commitments.push({ start, end: dayEnd });
      }
    }

    if (!isWorkDay || planningNow.getTime() >= dayEnd.getTime()) {
      dayResults.push({ date, isWorkDay, availableMins: 0, taskIds: [], plan: null });
      continue;
    }

    let windows = freeWindows(planningNow, workEndMins, commitments);
    const allDayAnchorMins = params.tasks
      .filter((task) => {
        if (task.status === 'done' || task.time_role !== 'event' || validClock(task.intended_time) || (task.estimate_mins || 0) < 240) return false;
        const surfaceDate = parseDate(task.surface_date);
        const dueDate = parseDate(task.due_date);
        const fixedDate = surfaceDate ? (surfaceDate >= startDate ? surfaceDate : startDate) : (dueDate && dueDate >= startDate ? dueDate : startDate);
        return fixedDate === date;
      })
      .reduce((total, task) => total + remainingFixedMins(task), 0);
    let reserve = Math.max(0, Math.round((dayInputs.get(date)?.reservedMins ?? 0) + allDayAnchorMins));
    for (const window of [...windows].reverse()) {
      if (reserve <= 0) break;
      const take = Math.min(window.mins, reserve);
      commitments.push({ start: new Date(window.endMs - take * 60000), end: new Date(window.endMs) });
      reserve -= take;
    }
    windows = freeWindows(planningNow, workEndMins, commitments);
    const availableMins = windows.reduce((total, window) => total + window.mins, 0);
    const eligible = [...remaining.values()].filter((task) => {
      const surfaceDate = parseDate(task.surface_date);
      const dueDate = parseDate(task.due_date);
      const notBefore = surfaceDate ?? dueDate;
      if (notBefore && notBefore > date) return false;
      // Work that belongs to the start day stays visible there as an
      // exception. Do not move it to a later day and hide it from Today.
      if (offset > 0 && task.due_today) return false;
      if (offset > 0 && ((surfaceDate && surfaceDate <= startDate) || (dueDate && dueDate <= startDate))) return false;
      // Active work is already in progress on Today. Do not create a new
      // projected placement for it or carry it into a future day.
      if (task.status === 'active') return false;
      return true;
    });

    if (!eligible.length || availableMins <= 0) {
      dayResults.push({ date, isWorkDay, availableMins, taskIds: [], plan: null });
      continue;
    }

    // Mark due/overdue work as due in this ephemeral planning copy. This is
    // input to the existing fit engine only; the source Task is untouched.
    const planningTasks = eligible.map((task) => {
      const dueDate = parseDate(task.due_date);
      return dueDate && dueDate <= date ? { ...task, due_today: true } : task;
    });
    const plan = buildLiveDayPlan({
      now: planningNow,
      openTasks: planningTasks,
      history: params.history,
      runtime: params.runtime,
      remainingWindowMins: availableMins,
      commitments,
      workEndMins,
    });
    const placedIds = plan.fitsIds.filter((id) => remaining.has(id));
    for (const id of placedIds) {
      const taskPlan = plan.byId[id];
      assignments[id] = {
        taskId: id,
        date,
        fixed: false,
        projectedStartMs: taskPlan?.projectedStartMs ?? null,
        projectedEndMs: taskPlan?.projectedEndMs ?? null,
        durationKnown: taskPlan?.durationKnown ?? false,
        reason: taskPlan?.reason ?? 'Provisional placement from the multi-day plan.',
      };
      remaining.delete(id);
    }
    dayResults.push({ date, isWorkDay, availableMins, taskIds: placedIds, plan });
  }

  for (const [id, task] of remaining) {
    if (task.status === 'active') {
      unallocatedReasons[id] = 'Active work stays on its current day; Dokkit will not move it automatically.';
      continue;
    }
    const notBefore = parseDate(task.surface_date) ?? parseDate(task.due_date);
    if (notBefore && notBefore > endDate) {
      unallocatedReasons[id] = 'Its date falls beyond the current planning horizon.';
      continue;
    }

    const eligibleStart = notBefore && notBefore > startDate ? notBefore : startDate;
    const eligibleDays = dayResults.filter(
      (day) => day.date >= eligibleStart && day.isWorkDay
    );
    const unavailableDay = eligibleDays.find(
      (day) => dayInputs.get(day.date)?.unavailableReason
    );
    if (unavailableDay) {
      unallocatedReasons[id] =
        `Placement withheld: ${dayInputs.get(unavailableDay.date)?.unavailableReason}`;
      continue;
    }
    if (eligibleDays.length === 0) {
      unallocatedReasons[id] = 'No configured working day falls within the current planning horizon.';
      continue;
    }

    const taskPlans = eligibleDays
      .map((day) => day.plan?.byId[id])
      .filter((plan): plan is LiveTaskPlan => plan != null);
    const blockedPlan = taskPlans.find((plan) => plan.fit === 'blocked');
    if (blockedPlan) {
      unallocatedReasons[id] = blockedPlan.reason;
      continue;
    }

    const estimatedMins = Math.max(
      0,
      ...taskPlans.map((plan) => plan.estimatedRemainingMins)
    );
    const largestFreeBlock = Math.max(
      0,
      ...eligibleDays.flatMap((day) =>
        (day.plan?.freeWindows ?? []).map((window) => window.mins)
      )
    );
    if (largestFreeBlock <= 0) {
      unallocatedReasons[id] =
        'No free working-time block remains on an eligible working day in the current planning horizon.';
    } else if (estimatedMins > largestFreeBlock) {
      unallocatedReasons[id] =
        `Needs about ${estimatedMins}m uninterrupted; the largest free block in the current planning horizon is ${largestFreeBlock}m.`;
    } else {
      unallocatedReasons[id] =
        `Suitable blocks were allocated to higher-priority work; this needs about ${estimatedMins}m uninterrupted.`;
    }
  }

  const unallocatedIds = [...remaining.keys()];
  const unallocatedSet = new Set(unallocatedIds);
  for (const day of dayResults) {
    if (!day.plan) continue;
    const exceptionIds = unallocatedIds.filter((id) => {
      const task = remaining.get(id)!;
      const surfaceDate = parseDate(task.surface_date);
      const dueDate = parseDate(task.due_date);
      const eligibleDate = surfaceDate && surfaceDate >= startDate
        ? surfaceDate
        : dueDate && dueDate >= startDate
          ? dueDate
          : startDate;
      return eligibleDate === day.date;
    });
    const displayIds = new Set([...day.taskIds, ...exceptionIds]);
    const tasks = day.plan.tasks
      .filter((task) => displayIds.has(task.id))
      .map((task) => {
        if (!unallocatedSet.has(task.id) || task.fit === 'blocked') return task;
        return {
          ...task,
          fit: 'unknown' as const,
          fitLabel: 'Not enough evidence' as const,
          reason: unallocatedReasons[task.id],
          geometryReason: /uninterrupted|Suitable blocks/.test(unallocatedReasons[task.id])
            ? unallocatedReasons[task.id]
            : task.geometryReason,
          movable: false,
          protected: true,
        };
      });
    const byId = Object.fromEntries(tasks.map((task) => [task.id, task]));
    const plannedTaskMins = day.taskIds.reduce(
      (total, id) => total + (day.plan!.byId[id]?.estimatedRemainingMins ?? 0),
      0
    );
    const status = plannedTaskMins <= 0
      ? 'clear'
      : plannedTaskMins > day.availableMins * 0.85
        ? 'tight'
        : 'comfortable';
    day.plan = {
      ...day.plan,
      tasks,
      byId,
      fitsIds: [...day.taskIds],
      uncertainIds: tasks.filter((task) => task.fit === 'unknown' || task.fit === 'uncertain' || task.fit === 'needs_context').map((task) => task.id),
      movableIds: tasks.filter((task) => task.movable && !task.protected).map((task) => task.id),
      overflowIds: tasks.filter((task) => unallocatedSet.has(task.id) && task.fit !== 'blocked').map((task) => task.id),
      nextTaskId: day.plan.nextTaskId ?? day.taskIds[0] ?? null,
      status,
      remainingWorkMins: plannedTaskMins,
      dayRead: status === 'clear'
        ? 'No work has been allocated to this day.'
        : status === 'tight'
          ? 'The allocated work uses most of the available working time.'
          : 'The allocated work fits within this working day.',
      sequence: {
        ...day.plan.sequence,
        orderedIds: day.plan.sequence.orderedIds.filter((id) => displayIds.has(id)),
        fitsIds: [...day.taskIds],
        carryIds: day.plan.sequence.carryIds.filter((id) => displayIds.has(id) && !unallocatedSet.has(id)),
        unknownIds: day.plan.sequence.unknownIds.filter((id) => displayIds.has(id)),
        totalLoadMins: tasks.reduce((total, task) => total + task.estimatedRemainingMins, 0),
      },
      pack: {
        ...day.plan.pack,
        overflowIds: tasks.filter((task) => unallocatedSet.has(task.id) && task.fit !== 'blocked').map((task) => task.id),
      },
    };
  }

  return {
    startDate,
    endDate,
    days: dayResults,
    assignments,
    unallocatedIds,
    unallocatedReasons,
  };
}

function clockMinutes(value: string, fallback: number): number {
  if (!validClock(value)) return fallback;
  const [hour, minute] = value.split(':').map(Number);
  return hour * 60 + minute;
}
