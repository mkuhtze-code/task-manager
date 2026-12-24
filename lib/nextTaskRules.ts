/**
 * What happens next — one deterministic projection from real day facts.
 *
 * The ranking is plain rules, not a model. It reads only stored task fields,
 * fixed commitments, owner order rules, and the work window. Every unknown
 * estimate or travel leg stays unknown and never becomes a guessed number.
 */

import type { Task } from '@/lib/taskTypes';
import { getTaskReadiness } from '@/lib/taskReadiness';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fmtClock, fmtMins, localDateStr } from '@/lib/timeFormat';

export type NextTaskRule = {
  id: string;
  user_id: string;
  before_task_id: string;
  after_task_id: string;
  before_label: string;
  after_label: string;
  evidence_count: number;
  created_at: string;
  updated_at: string;
};

export type NextTaskRulePreference = Pick<
  NextTaskRule,
  'before_task_id' | 'after_task_id' | 'before_label' | 'after_label' | 'evidence_count'
>;

export type RankingCommitment = {
  start: Date;
  end: Date;
  title?: string | null;
};

export type NextTaskTier =
  | 'active'
  | 'fixed_clock'
  | 'due'
  | 'fits_window'
  | 'fit_unknown'
  | 'later';

export type NextTaskEvidence = {
  rank: number;
  tier: NextTaskTier;
  why: string[];
  windowLabel: string;
  windowStartMs: number | null;
  windowEndMs: number | null;
  unknownEstimate: boolean;
  unknownTravel: boolean;
};

export type NextWorkProjection = {
  orderedIds: string[];
  rankById: Record<string, number>;
  evidenceById: Record<string, NextTaskEvidence>;
  nextTaskId: string | null;
  nextAfterTaskIdById: Record<string, string | null>;
};

export type RankNextWorkInput = {
  tasks: Task[];
  commitments?: RankingCommitment[];
  rules?: NextTaskRulePreference[];
  now: Date;
  /** Wall-clock minute (0–1439) when the workday ends. */
  workEndMins?: number | null;
  workStartMins?: number | null;
  /** Fallback window when no work end is supplied. */
  remainingWindowMins?: number | null;
  /** Manual / route-aware modes keep their existing order; evidence still applies. */
  lockOrderIds?: string[] | null;
  /** Tasks with an open wait; they are skipped like any other blocked work. */
  blockedTaskIds?: string[] | null;
  /** Keep fixed tasks outside working hours in the projection (Today list order only). */
  includeFixedOutsideWorkHours?: boolean;
};

type TaskFacts = {
  task: Task;
  carried: boolean;
  fixedMins: number | null;
  estimateMins: number | null;
  needsTravel: boolean;
  travelMins: number;
  travelUnknown: boolean;
  overdue: boolean;
  dueToday: boolean;
  dueSort: string | null;
  tier: NextTaskTier;
  orderPosition: number;
};

type Gap = {
  startMs: number;
  endMs: number;
  beforeTitle: string | null;
  beforeStartMs: number | null;
};

function clockMinutes(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = /^(\d{1,2}):(\d{2})/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

function clockText(totalMins: number): string {
  const safe = Math.max(0, Math.min(1439, Math.round(totalMins)));
  const hh = String(Math.floor(safe / 60)).padStart(2, '0');
  const mm = String(safe % 60).padStart(2, '0');
  return fmtClock(`${hh}:${mm}`);
}

function clockTextAt(date: Date): string {
  return fmtClock(
    `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  );
}

function atMinuteOn(base: Date, minute: number): Date {
  return new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate(),
    Math.floor(minute / 60),
    minute % 60,
    0,
    0
  );
}

/**
 * A task fixed outside the saved working window is not next work. Carried
 * tasks lose their old clock time, and an active task is already running.
 */
export function isFixedTaskOutsideWorkWindow(
  task: Pick<Task, 'status' | 'surface_date' | 'intended_time' | 'time_role'>,
  now: Date,
  workStartMins?: number | null,
  workEndMins?: number | null,
): boolean {
  if (workStartMins == null || workEndMins == null) return false;
  if (task.status === 'active' || task.time_role === 'deadline') return false;
  const todayStr = localDateStr(now);
  const surface = task.surface_date ? String(task.surface_date).slice(0, 10) : null;
  const carried = Boolean(surface && /^\d{4}-\d{2}-\d{2}$/.test(surface) && surface < todayStr);
  if (carried) return false;
  const fixedMins = clockMinutes(task.intended_time);
  if (fixedMins == null) return false;
  return fixedMins < workStartMins || fixedMins >= workEndMins;
}

function buildGaps(
  now: Date,
  workEndMins: number | null | undefined,
  remainingWindowMins: number | null | undefined,
  commitments: RankingCommitment[]
): Gap[] {
  const nowMs = now.getTime();
  const endMs =
    workEndMins != null
      ? atMinuteOn(now, workEndMins).getTime()
      : nowMs + Math.max(0, remainingWindowMins ?? 480) * 60000;
  if (endMs <= nowMs) return [];

  const raw = commitments
    .map((c) => ({
      start: Math.max(c.start.getTime(), nowMs),
      end: Math.min(c.end.getTime(), endMs),
      title: c.title ?? null,
    }))
    .filter((c) => c.end > c.start)
    .sort((a, b) => a.start - b.start);

  const titleByStart = new Map<number, string>();
  for (const c of commitments) {
    const start = c.start.getTime();
    if (start >= nowMs && start <= endMs && c.title) titleByStart.set(start, c.title);
  }

  const busy: Array<{ start: number; end: number }> = [];
  for (const block of raw) {
    const last = busy[busy.length - 1];
    if (last && block.start <= last.end) last.end = Math.max(last.end, block.end);
    else busy.push({ start: block.start, end: block.end });
  }

  const gaps: Gap[] = [];
  let cursor = nowMs;
  for (const block of busy) {
    if (block.start > cursor) {
      gaps.push({
        startMs: cursor,
        endMs: block.start,
        beforeTitle: titleByStart.get(block.start) ?? null,
        beforeStartMs: titleByStart.has(block.start) ? block.start : null,
      });
    }
    cursor = Math.max(cursor, block.end);
  }
  if (endMs > cursor) {
    const endCommitment = [...commitments]
      .filter((c) => c.start.getTime() === endMs)
      .sort((a, b) => (a.title ? 0 : 1) - (b.title ? 0 : 1))[0];
    gaps.push({
      startMs: cursor,
      endMs,
      beforeTitle: endCommitment?.title ?? null,
      beforeStartMs: endCommitment ? endCommitment.start.getTime() : null,
    });
  }
  return gaps;
}

/**
 * Stable topological order for owner rules inside one tier. Rules only apply
 * between tasks that tie on the tier's primary key (fixed clock / due date).
 * Cycles fall back to the base order rather than inventing a winner.
 */
function sortTierWithRules(
  items: TaskFacts[],
  rules: NextTaskRulePreference[],
  baseCompare: (a: TaskFacts, b: TaskFacts) => number,
  primaryKey: (facts: TaskFacts) => string | number | null
): TaskFacts[] {
  if (items.length <= 1) return [...items];
  const byId = new Map(items.map((facts) => [facts.task.id, facts]));
  const outgoing = new Map<string, string[]>();
  const indegree = new Map<string, number>();
  for (const facts of items) indegree.set(facts.task.id, 0);

  const seenEdges = new Set<string>();
  for (const rule of rules) {
    const before = byId.get(rule.before_task_id);
    const after = byId.get(rule.after_task_id);
    if (!before || !after || before === after) continue;
    if (primaryKey(before) !== primaryKey(after)) continue;
    const id = before.task.id;
    const nextId = after.task.id;
    const edge = `${id}\u0000${nextId}`;
    if (seenEdges.has(edge)) continue;
    seenEdges.add(edge);
    outgoing.set(id, [...(outgoing.get(id) ?? []), nextId]);
    indegree.set(nextId, (indegree.get(nextId) ?? 0) + 1);
  }

  const available = items
    .filter((facts) => (indegree.get(facts.task.id) ?? 0) === 0)
    .sort(baseCompare);
  const ranked: TaskFacts[] = [];
  while (available.length > 0) {
    const facts = available.shift() as TaskFacts;
    ranked.push(facts);
    for (const nextId of outgoing.get(facts.task.id) ?? []) {
      const remaining = (indegree.get(nextId) ?? 0) - 1;
      indegree.set(nextId, remaining);
      if (remaining === 0) {
        const nextFacts = byId.get(nextId);
        if (nextFacts) {
          available.push(nextFacts);
          available.sort(baseCompare);
        }
      }
    }
  }

  if (ranked.length < items.length) {
    const rankedIds = new Set(ranked.map((facts) => facts.task.id));
    for (const facts of [...items].sort(baseCompare)) {
      if (!rankedIds.has(facts.task.id)) ranked.push(facts);
    }
  }
  return ranked;
}

function dueFacts(task: Task, todayStr: string): {
  overdue: boolean;
  dueToday: boolean;
  dueSort: string | null;
} {
  const dueDate = task.due_date ? String(task.due_date).slice(0, 10) : null;
  const overdue = Boolean(dueDate && /^\d{4}-\d{2}-\d{2}$/.test(dueDate) && dueDate < todayStr);
  const dueToday = Boolean(task.due_today || dueDate === todayStr);
  return {
    overdue,
    dueToday,
    dueSort: overdue ? dueDate : dueToday ? todayStr : null,
  };
}

function taskFacts(task: Task, now: Date, todayStr: string, orderPosition: number): Omit<TaskFacts, 'tier'> {
  const surface = task.surface_date ? String(task.surface_date).slice(0, 10) : null;
  const carried = Boolean(surface && /^\d{4}-\d{2}-\d{2}$/.test(surface) && surface < todayStr);
  const fixedMins = carried ? null : clockMinutes(task.intended_time);
  const estimateMins =
    typeof task.estimate_mins === 'number' && task.estimate_mins > 0
      ? Math.max(0, task.estimate_mins - Math.max(0, task.logged_mins ?? 0))
      : null;
  const needsTravel = Boolean(task.requires_visit && task.location_text);
  const drive = Number(task.drive_mins_to_next ?? 0);
  const travelKnown = Number.isFinite(drive) && drive > 0;
  const travelMins = needsTravel && travelKnown ? drive : 0;
  const travelUnknown = needsTravel && !travelKnown;
  return {
    task,
    carried,
    fixedMins,
    estimateMins,
    needsTravel,
    travelMins,
    travelUnknown,
    orderPosition,
    ...dueFacts(task, todayStr),
  };
}

function mathTier(facts: Omit<TaskFacts, 'tier'>, gaps: Gap[]): NextTaskTier {
  if (facts.task.status === 'active') return 'active';
  if (facts.fixedMins != null) return 'fixed_clock';
  if (facts.overdue || facts.dueToday) return 'due';
  if (facts.estimateMins == null || facts.travelUnknown) return 'fit_unknown';
  const requiredMs = (facts.estimateMins + facts.travelMins) * 60000;
  return gaps.some((gap) => gap.endMs - gap.startMs >= requiredMs)
    ? 'fits_window'
    : 'later';
}

function consumeGap(gaps: Gap[], startMs: number, endMs: number): void {
  for (let index = 0; index < gaps.length; index++) {
    const gap = gaps[index];
    if (endMs <= gap.startMs || startMs >= gap.endMs) continue;
    if (startMs <= gap.startMs && endMs >= gap.endMs) {
      gaps.splice(index, 1);
      index -= 1;
    } else if (startMs <= gap.startMs) {
      gaps[index] = { ...gap, startMs: endMs };
    } else if (endMs >= gap.endMs) {
      gaps[index] = { ...gap, endMs: startMs };
    } else {
      // A fixed block in the middle splits the gap.
      const tail = { ...gap, startMs: endMs };
      gaps[index] = { ...gap, endMs: startMs };
      gaps.splice(index + 1, 0, tail);
      index += 1;
    }
  }
}

/**
 * Build the shared "what next" projection. No model call, no database write.
 */
export function buildNextWorkProjection(input: RankNextWorkInput): NextWorkProjection {
  const now = input.now;
  const todayStr = localDateStr(now);
  const commitments = input.commitments ?? [];
  const rules = input.rules ?? [];
  const gaps = buildGaps(now, input.workEndMins, input.remainingWindowMins, commitments);
  const blockedTaskIds = new Set(input.blockedTaskIds ?? []);
  const open = input.tasks.filter((task) =>
    getTaskReadiness(task).ready &&
    !blockedTaskIds.has(task.id) &&
    (input.includeFixedOutsideWorkHours === true ||
      !isFixedTaskOutsideWorkWindow(task, now, input.workStartMins, input.workEndMins))
  );

  const factsById = new Map<string, TaskFacts>();
  open.forEach((task, index) => {
    const base = taskFacts(task, now, todayStr, index);
    factsById.set(task.id, { ...base, tier: mathTier(base, gaps) });
  });

  const tierOrder: Record<NextTaskTier, number> = {
    active: 0,
    fixed_clock: 1,
    due: 2,
    fits_window: 3,
    fit_unknown: 4,
    later: 5,
  };
  const compareTie = (a: TaskFacts, b: TaskFacts): number => {
    if (a.carried !== b.carried) return a.carried ? -1 : 1;
    const estA = a.estimateMins ?? Number.MAX_SAFE_INTEGER;
    const estB = b.estimateMins ?? Number.MAX_SAFE_INTEGER;
    if (estA !== estB) return estA - estB;
    if (a.task.order_index !== b.task.order_index) {
      return a.task.order_index - b.task.order_index;
    }
    return a.orderPosition - b.orderPosition;
  };
  const compareTierPrimary = (a: TaskFacts, b: TaskFacts): number => {
    if (a.tier === 'fixed_clock' && a.fixedMins !== b.fixedMins) {
      return (a.fixedMins ?? Number.MAX_SAFE_INTEGER) - (b.fixedMins ?? Number.MAX_SAFE_INTEGER);
    }
    if (a.tier === 'due' && a.dueSort !== b.dueSort) {
      return (a.dueSort ?? '').localeCompare(b.dueSort ?? '');
    }
    return 0;
  };
  const compareBase = (a: TaskFacts, b: TaskFacts): number =>
    compareTierPrimary(a, b) || compareTie(a, b);
  const tierPrimaryKey = (facts: TaskFacts): string | number | null =>
    facts.tier === 'fixed_clock'
      ? facts.fixedMins
      : facts.tier === 'due'
        ? facts.dueSort
        : null;
  const tiered = new Map<NextTaskTier, TaskFacts[]>();
  for (const facts of factsById.values()) {
    tiered.set(facts.tier, [...(tiered.get(facts.tier) ?? []), facts]);
  }
  const sorted = (Object.keys(tierOrder) as NextTaskTier[]).flatMap((tier) =>
    sortTierWithRules(tiered.get(tier) ?? [], rules, compareBase, tierPrimaryKey)
  );
  let orderedFacts: TaskFacts[];
  if (input.lockOrderIds && input.lockOrderIds.length > 0) {
    const byId = new Map(sorted.map((facts) => [facts.task.id, facts]));
    const locked: TaskFacts[] = [];
    for (const id of input.lockOrderIds) {
      const facts = byId.get(id);
      if (facts && !locked.includes(facts)) locked.push(facts);
    }
    for (const facts of sorted) {
      if (!locked.includes(facts)) locked.push(facts);
    }
    orderedFacts = locked;
  } else {
    orderedFacts = sorted;
  }

  const mutableGaps = buildGaps(now, input.workEndMins, input.remainingWindowMins, commitments);
  const evidenceById: Record<string, NextTaskEvidence> = {};
  const rankById: Record<string, number> = {};

  orderedFacts.forEach((facts, index) => {
    const task = facts.task;
    const rank = index + 1;
    rankById[task.id] = rank;
    const unknownEstimate = facts.estimateMins == null;
    const why: string[] = [];

    let windowStartMs: number | null = null;
    let windowEndMs: number | null = null;
    let windowLabel = 'Time window unknown';
    let fitLabel: string | null = null;

    if (facts.tier === 'active') {
      why.push('Running now');
    } else if (facts.fixedMins != null) {
      why.push(`Fixed ${clockText(facts.fixedMins)}`);
    } else if (facts.overdue) {
      why.push('Overdue');
    } else if (facts.dueToday) {
      why.push('Due today');
    }

    // Missing time facts stay quiet on the surface. The flags above keep the
    // uncertainty for fit decisions without printing placeholder copy.
    if (!unknownEstimate) why.push(`Stored estimate ${fmtMins(facts.estimateMins as number)}`);
    if (facts.needsTravel && !facts.travelUnknown) {
      why.push(`Travel ${fmtMins(facts.travelMins)}`);
    }
    if (facts.carried) why.push('Carried work');

    const matchingRule = rules.find((rule) => {
      const otherId =
        rule.after_task_id === task.id
          ? rule.before_task_id
          : rule.before_task_id === task.id
            ? rule.after_task_id
            : null;
      if (!otherId) return false;
      const other = factsById.get(otherId);
      if (!other || other.tier !== facts.tier) return false;
      if (facts.tier === 'fixed_clock') return other.fixedMins === facts.fixedMins;
      if (facts.tier === 'due') return other.dueSort === facts.dueSort;
      return true;
    });
    if (matchingRule) {
      const beforeLabel = matchingRule.before_label || 'another task';
      const afterLabel = matchingRule.after_label || 'this task';
      why.push(
        matchingRule.after_task_id === task.id
          ? `Your order after "${beforeLabel}" · ${matchingRule.evidence_count}×`
          : `Your order before "${afterLabel}" · ${matchingRule.evidence_count}×`
      );
    }

    if (facts.tier === 'fixed_clock' && facts.fixedMins != null) {
      const startDate = atMinuteOn(now, facts.fixedMins);
      windowStartMs = startDate.getTime();
      if (facts.estimateMins != null) {
        const endMs = windowStartMs + facts.estimateMins * 60000;
        windowEndMs = endMs;
        consumeGap(mutableGaps, windowStartMs, endMs);
        windowLabel = `${clockTextAt(startDate)}–${clockText(facts.fixedMins + facts.estimateMins)}`;
      } else {
        windowLabel = `Fixed ${clockText(facts.fixedMins)}`;
      }
    } else if (facts.tier === 'active') {
      const startDate = now;
      windowStartMs = startDate.getTime();
      if (facts.estimateMins != null) {
        const endMs = windowStartMs + facts.estimateMins * 60000;
        windowEndMs = endMs;
        consumeGap(mutableGaps, windowStartMs, endMs);
        windowLabel = `${clockTextAt(startDate)}–${clockTextAt(new Date(endMs))}`;
      } else {
        windowLabel = '';
      }
    } else if (facts.estimateMins == null) {
      windowLabel = '';
    } else if (facts.travelUnknown) {
      windowLabel = '';
    } else {
      const requiredMs = (facts.estimateMins + facts.travelMins) * 60000;
      const gap = mutableGaps.find((candidate) => candidate.endMs - candidate.startMs >= requiredMs);
      if (gap) {
        const gapEndMs = gap.endMs;
        const gapTitle = gap.beforeTitle;
        const gapBeforeStartMs = gap.beforeStartMs;
        const taskStartMs = gap.startMs + facts.travelMins * 60000;
        const taskEndMs = taskStartMs + facts.estimateMins * 60000;
        windowStartMs = taskStartMs;
        windowEndMs = taskEndMs;
        consumeGap(mutableGaps, gap.startMs, taskEndMs);
        windowLabel = `${clockTextAt(new Date(taskStartMs))}–${clockTextAt(new Date(taskEndMs))}`;
        if (gapTitle) {
          fitLabel = `Fits before ${gapTitle}${gapBeforeStartMs != null ? ` ${clockTextAt(new Date(gapBeforeStartMs))}` : ''}`;
        } else if (gapEndMs > taskEndMs) {
          fitLabel = 'Fits in free time';
        } else {
          fitLabel = 'Fits in the day';
        }
      } else if (facts.tier === 'later') {
        windowLabel = 'No free window';
        fitLabel = 'No free window today';
      }
    }

    if (fitLabel) why.push(fitLabel);

    evidenceById[task.id] = {
      rank,
      tier: facts.tier,
      why,
      windowLabel,
      windowStartMs,
      windowEndMs,
      unknownEstimate,
      unknownTravel: facts.travelUnknown,
    };
  });

  const orderedIds = orderedFacts.map((facts) => facts.task.id);
  const nextAfterTaskIdById: Record<string, string | null> = {};
  orderedIds.forEach((id, index) => {
    nextAfterTaskIdById[id] = orderedIds[index + 1] ?? null;
  });

  return {
    orderedIds,
    rankById,
    evidenceById,
    nextTaskId: orderedIds[0] ?? null,
    nextAfterTaskIdById,
  };
}

/** Convenience for callers that only need the ranked ids. */
export function rankNextTaskIds(input: RankNextWorkInput): string[] {
  return buildNextWorkProjection(input).orderedIds;
}

export function buildNextTaskCommitments(
  rows: Array<{ title?: string | null; start_at?: string | null; start_time?: string | null; end_at?: string | null; duration_mins?: number | null; all_day?: boolean | null }>
): RankingCommitment[] {
  const out: RankingCommitment[] = [];
  for (const row of rows) {
    if (row.all_day) continue;
    const startRaw = row.start_at ?? row.start_time ?? null;
    if (!startRaw) continue;
    const start = new Date(startRaw);
    if (!Number.isFinite(start.getTime())) continue;
    let end: Date | null = row.end_at ? new Date(row.end_at) : null;
    if (!end || !Number.isFinite(end.getTime())) {
      const mins = typeof row.duration_mins === 'number' && row.duration_mins > 0 ? row.duration_mins : null;
      end = mins != null ? new Date(start.getTime() + mins * 60000) : null;
    }
    if (!end || end.getTime() <= start.getTime()) continue;
    out.push({ start, end, title: row.title?.trim() || null });
  }
  return out;
}

export async function fetchNextTaskRules(
  supabase: SupabaseClient,
  userId: string
): Promise<NextTaskRule[]> {
  const { data, error } = await supabase
    .from('next_task_rules')
    .select('id, user_id, before_task_id, after_task_id, before_label, after_label, evidence_count, created_at, updated_at')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false });
  if (error) {
    console.warn('[nextTaskRules] could not read rules', error.message);
    return [];
  }
  return (data ?? []) as NextTaskRule[];
}

export type NextOrderActionResult = {
  saved: boolean;
  message: string;
};

export type RecordNextTaskPreferenceResult = {
  status: 'saved' | 'conflict' | 'ignored' | 'error';
  rule?: NextTaskRule;
  message?: string;
};

export async function recordNextTaskPreference(
  supabase: SupabaseClient,
  params: { beforeTaskId: string; afterTaskId: string; beforeLabel: string; afterLabel: string }
): Promise<RecordNextTaskPreferenceResult> {
  const { data, error } = await supabase.rpc('record_next_task_preference', {
    p_before: params.beforeTaskId,
    p_after: params.afterTaskId,
    p_before_label: params.beforeLabel,
    p_after_label: params.afterLabel,
  });
  if (error) return { status: 'error', message: error.message };
  let payload = data;
  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload);
    } catch {
      payload = null;
    }
  }
  if (!payload || typeof payload !== 'object') return { status: 'error', message: 'No rule result returned.' };
  const result = payload as { status?: string; rule?: NextTaskRule; message?: string };
  const status =
    result.status === 'saved' || result.status === 'conflict' || result.status === 'ignored'
      ? result.status
      : 'error';
  return { status, rule: result.rule, message: result.message };
}
