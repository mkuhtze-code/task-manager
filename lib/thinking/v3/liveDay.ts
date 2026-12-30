/**
 * Live day model — presentation-facing plan derived from authoritative
 * dayFit + sequence + availability. Pure. Deterministic.
 *
 * Temporal packing: free windows (interval complement) + ordered first-fit.
 * Composes day-fit profiles and adds contiguous-window honesty so Σ free ≠
 * “fits”. The pack owns the projected times and the carry list.
 */

import type { FitState } from '@/lib/thinking/v3/types';
import type { FitDecision } from '@/lib/thinking/v3/fit';
import {
  orderSequenceItems,
  sequenceItemFromProfile,
  minsToNextCommitment,
  type SequencePlan,
} from '@/lib/thinking/v3/sequence';
import {
  profileTask,
  type DayFitProfile,
} from '@/lib/dayFit';
import type { HistoricalTask } from '@/lib/taskIntelligence';
import type { RuntimeObservations } from '@/lib/thinking/runtimeObservations';
import { isWaitingForTrigger, type Task } from '@/lib/taskTypes';
import { getTaskReadiness } from '@/lib/taskReadiness';
import { areSamePlace } from '@/lib/thinking/relationships/spatial';

export type LiveDayStatus =
  | 'comfortable'
  | 'tight'
  | 'overloaded'
  | 'clear';

export type LiveFitLabel =
  | 'Protected'
  | 'Fits well'
  | 'Fits'
  | 'Uncertain'
  | 'Likely later'
  | 'Blocked'
  | 'Can move'
  | 'Not enough evidence';

/** Free interval on the working horizon (geometry, not just duration). */
export type FreeWindow = {
  startMs: number;
  endMs: number;
  mins: number;
};

export type PackedPlacement = {
  id: string;
  windowIndex: number;
  /** Projected start if work ran back-to-back in this window. */
  startMs: number;
  endMs: number;
  costMins: number;
};

export type PackResult = {
  placed: PackedPlacement[];
  placedIds: string[];
  overflowIds: string[];
  /** Windows after packing (remaining capacity per slot). */
  windowsRemaining: FreeWindow[];
};

export type DuplicateTaskWarning = {
  /** The two open tasks that look like the same work. Neither is removed. */
  taskIds: [string, string];
  reason: string;
};

export type LiveTaskPlan = {
  id: string;
  fit: FitState;
  fitLabel: LiveFitLabel;
  confidence: FitDecision['confidence'] | null;
  estimatedRemainingMins: number;
  /** False when the duration is inferred; inferred estimates still support provisional day placement. */
  durationKnown: boolean;
  cumulativeStartMins: number;
  cumulativeEndMins: number;
  reason: string;
  /** History-backed behavioural signal, independent of free-window geometry. */
  behaviourReason: string | null;
  /** Contiguous-window constraint, independent of learned disposition. */
  geometryReason: string | null;
  protected: boolean;
  movable: boolean;
  /** True when ordered first-fit found a contiguous free window. */
  inWindow: boolean;
  /** Projected start within a free window (ms since epoch), if packed. */
  projectedStartMs: number | null;
  projectedEndMs: number | null;
  preferredDayPart: 'morning' | 'midday' | 'afternoon' | 'evening' | null;
  /** Other open tasks that look like the same work. These tasks stay scheduled. */
  duplicateOfIds: string[];
};

export type LiveDayPlan = {
  now: Date;
  availableMins: number;
  remainingWorkMins: number;
  plannedTaskMins: number;
  fitsIds: string[];
  uncertainIds: string[];
  movableIds: string[];
  overflowIds: string[];
  nextTaskId: string | null;
  status: LiveDayStatus;
  tasks: LiveTaskPlan[];
  byId: Record<string, LiveTaskPlan>;
  /** Pack-owned sequence: orderedIds follows projected clock; carryIds is actual overflow. */
  sequence: SequencePlan;
  /** Possible duplicate pairs. They are flagged, never removed automatically. */
  duplicateWarnings: DuplicateTaskWarning[];
  pack: PackResult;
  freeWindows: FreeWindow[];
  dayRead: string;
  minsToNextCommitment: number | null;
};

const FIT_LABEL: Record<string, LiveFitLabel> = {
  protect: 'Protected',
  strong: 'Fits well',
  possible: 'Fits',
  uncertain: 'Uncertain',
  poor: 'Likely later',
  blocked: 'Blocked',
  carry_safe: 'Can move',
  unknown: 'Not enough evidence',
  needs_context: 'Not enough evidence',
};

function softenEngineReason(raw: string): string {
  return raw
    .replace(
      /^using structure until personal evidence builds$/i,
      'Using structure until more of your history builds'
    )
    .replace(/^would overrun next commitment$/i, 'Would run into the next fixed commitment')
    .replace(/^exceeds remaining window; often moves forward$/i, 'More than the remaining day; this kind of work often moves')
    .replace(/^exceeds remaining window$/i, 'More than the remaining workable day')
    .replace(/^day over capacity/i, 'Day is already full')
    .trim();
}

function formatClock(ms: number): string {
  const d = new Date(ms);
  const h = d.getHours();
  const m = d.getMinutes();
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function learnedBehaviourReason(profile: DayFitProfile): string | null {
  const evidence = profile.fit?.reasons?.find((reason) =>
    /usually finished same day|often moves forward|repeatedly completed on a later day/i.test(reason)
  );
  if (evidence) return evidence;
  if (/usually finished same day|often moves forward|repeatedly completed on a later day/i.test(profile.behaviourHint ?? '')) {
    return profile.behaviourHint;
  }
  return null;
}

function packGeometryReason(
  packFail: 'none' | 'no_window' | 'fragmented',
  largestMins: number,
  cost: number
): string | null {
  if (packFail === 'fragmented' && cost > 0) {
    return largestMins <= 0
      ? 'No free block left in the working day.'
      : `Needs about ${cost}m uninterrupted; largest free block is ${largestMins}m.`;
  }
  if (packFail === 'no_window' && cost > 0) {
    return 'No room left in the remaining free blocks.';
  }
  return null;
}

function humanReason(
  profile: DayFitProfile,
  inWindow: boolean,
  packFail: 'none' | 'no_window' | 'fragmented',
  largestMins: number,
  cost: number
): string {
  const learnedPeriod = profile.learnedDayPart
    ? `Usually planned in the ${profile.learnedDayPart} from ${profile.learnedDayPartSamples ?? 0} similar completions.`
    : '';
  const behaviour = learnedBehaviourReason(profile);
  const geometry = profile.fit?.fit === 'poor' ? null : packGeometryReason(packFail, largestMins, cost);
  if (geometry) return [behaviour, geometry, learnedPeriod].filter(Boolean).join(' ');
  const fit = profile.fit?.fit ?? 'unknown';
  const fromEngine = behaviour ?? profile.fit?.reasons?.[0];
  if (fromEngine && fromEngine.length < 120) {
    const r = softenEngineReason(fromEngine);
    if (r) return r;
  }
  if (fit === 'protect') return 'Protected — stays in place unless you move it.';
  if (fit === 'strong') {
    return inWindow
      ? 'Fits comfortably with what you usually need for similar work.'
      : 'Usually fits this kind of work, but not in today’s free blocks.';
  }
  if (fit === 'possible') {
    return inWindow
      ? 'Fits in the remaining day.'
      : 'May fit if earlier work finishes on time.';
  }
  if (fit === 'uncertain') return 'Not enough evidence yet to be sure.';
  if (fit === 'poor') return 'Likely later — learned completion history supports moving this work.';
  if (fit === 'blocked') return 'Blocked by fixed time or missing context.';
  if (fit === 'carry_safe') return 'Flexible — can move if the day tightens.';
  return 'Not enough evidence yet.';
}

/**
 * Interval complement of commitments on [now, workEnd].
 * Merges overlapping busy blocks, then emits free windows with geometry.
 */
export function freeWindows(
  now: Date,
  workEndMins: number,
  commitments: Array<{ start: Date; end: Date }>
): FreeWindow[] {
  const nowMins = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
  if (nowMins >= workEndMins) return [];

  const horizonStart = now.getTime();
  const remainingDayMins = workEndMins - nowMins;
  const horizonEnd = horizonStart + remainingDayMins * 60000;

  const raw = commitments
    .map((c) => ({
      start: Math.max(c.start.getTime(), horizonStart),
      end: Math.min(c.end.getTime(), horizonEnd),
    }))
    .filter((b) => b.end > b.start)
    .sort((a, b) => a.start - b.start);

  // Merge overlaps / touches
  const busy: Array<{ start: number; end: number }> = [];
  for (const b of raw) {
    const last = busy[busy.length - 1];
    if (last && b.start <= last.end) {
      last.end = Math.max(last.end, b.end);
    } else {
      busy.push({ start: b.start, end: b.end });
    }
  }

  const windows: FreeWindow[] = [];
  let cursor = horizonStart;
  for (const b of busy) {
    if (b.start > cursor) {
      const mins = Math.round((b.start - cursor) / 60000);
      if (mins > 0) {
        windows.push({ startMs: cursor, endMs: b.start, mins });
      }
    }
    cursor = Math.max(cursor, b.end);
  }
  if (horizonEnd > cursor) {
    const mins = Math.round((horizonEnd - cursor) / 60000);
    if (mins > 0) {
      windows.push({ startMs: cursor, endMs: horizonEnd, mins });
    }
  }
  return windows;
}

/** Length-only view (tests / simple callers). */
export function freeWindowsMins(
  now: Date,
  workEndMins: number,
  commitments: Array<{ start: Date; end: Date }>
): number[] {
  return freeWindows(now, workEndMins, commitments).map((w) => w.mins);
}

export function largestWindowMins(windows: number[] | FreeWindow[]): number {
  if (windows.length === 0) return 0;
  if (typeof windows[0] === 'number') {
    return Math.max(...(windows as number[]));
  }
  return Math.max(...(windows as FreeWindow[]).map((w) => w.mins));
}

/**
 * Pack atomic tasks into real free windows.
 *
 * Priority groups remain authoritative; within a group, larger blocks are
 * packed first so a small task cannot strand a larger task that would fit.
 * Results retain the caller's input order for stable presentation.
 * costMins <= 0 are treated as placed without consuming a window.
 */
export function packOrderedIntoWindows(
  ordered: Array<{ id: string; costMins: number; priority?: number }>,
  windowsIn: FreeWindow[]
): PackResult {
  const windows: FreeWindow[] = windowsIn.map((w) => ({ ...w }));
  const placements = new Map<string, PackedPlacement>();
  const overflow = new Set<string>();
  const ranked = ordered
    .map((item, index) => ({
      ...item,
      index,
      cost: Math.max(0, Math.round(item.costMins)),
      priority: item.priority ?? 0,
    }))
    .sort(
      (a, b) =>
        a.priority - b.priority ||
        b.cost - a.cost ||
        a.index - b.index
    );

  for (const item of ranked) {
    if (item.cost <= 0) {
      placements.set(item.id, {
        id: item.id,
        windowIndex: -1,
        startMs: windows[0]?.startMs ?? 0,
        endMs: windows[0]?.startMs ?? 0,
        costMins: 0,
      });
      continue;
    }

    let packed = false;
    for (let i = 0; i < windows.length; i++) {
      const w = windows[i];
      if (w.mins + 0.5 >= item.cost) {
        const startMs = w.startMs;
        const endMs = startMs + item.cost * 60000;
        placements.set(item.id, {
          id: item.id,
          windowIndex: i,
          startMs,
          endMs,
          costMins: item.cost,
        });
        // Consume from the front of this window.
        w.startMs = endMs;
        w.mins = Math.max(0, Math.round((w.endMs - w.startMs) / 60000));
        packed = true;
        break;
      }
    }
    if (!packed) overflow.add(item.id);
  }

  const placed = ordered
    .map((item) => placements.get(item.id))
    .filter((placement): placement is PackedPlacement => placement != null);
  const overflowIds = ordered
    .filter((item) => overflow.has(item.id))
    .map((item) => item.id);

  return {
    placed,
    placedIds: placed.map((placement) => placement.id),
    overflowIds,
    windowsRemaining: windows.filter((w) => w.mins > 0),
  };
}

const DUPLICATE_STOPWORDS = new Set([
  'a', 'an', 'the', 'to', 'for', 'my', 'and', 'or', 'of', 'in', 'on',
  'with', 'about', 'some', 'this', 'that', 'it', 'up', 'out', 'please',
  'at', 'by', 'from', 'as', 'is', 'are', 'be', 'do', 'me', 'i', 'we',
  'you', 'he', 'she', 'they', 'then', 'there', 'here', 'again', 'just', 'also',
]);

const meaningfulTokenCache = new Map<string, Set<string>>();
const MEANINGFUL_TOKEN_CACHE_LIMIT = 2000;

function meaningfulTokens(value: string | null | undefined): Set<string> {
  if (!value) return new Set<string>();
  const cached = meaningfulTokenCache.get(value);
  if (cached) return cached;
  const result = new Set(
    value
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((token) => token.length > 1 && !DUPLICATE_STOPWORDS.has(token))
  );
  if (meaningfulTokenCache.size >= MEANINGFUL_TOKEN_CACHE_LIMIT) {
    const oldest = meaningfulTokenCache.keys().next().value;
    if (oldest !== undefined) meaningfulTokenCache.delete(oldest);
  }
  meaningfulTokenCache.set(value, result);
  return result;
}

function tokenOverlap(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const token of a) if (b.has(token)) shared += 1;
  return shared / (a.size + b.size - shared);
}

function sharesPlace(a: Task, b: Task): boolean {
  if (areSamePlace(a, b)) return true;
  const aTokens = meaningfulTokens(a.location_text);
  const bTokens = meaningfulTokens(b.location_text);
  if (aTokens.size === 0 || bTokens.size === 0) return false;
  if (aTokens.size === bTokens.size && [...aTokens].every((token) => bTokens.has(token))) {
    return true;
  }
  const smaller = aTokens.size <= bTokens.size ? aTokens : bTokens;
  const larger = smaller === aTokens ? bTokens : aTokens;
  // A street name is a useful group; one generic word is not.
  if (smaller.size < 2) return false;
  for (const token of smaller) if (!larger.has(token)) return false;
  return true;
}

function possibleDuplicateReason(a: Task, b: Task): string | null {
  const score = tokenOverlap(meaningfulTokens(a.text), meaningfulTokens(b.text));
  const samePlace = sharesPlace(a, b);
  const sameJob = a.job_id != null && a.job_id === b.job_id;
  if (score >= 0.75) return 'Nearly the same wording';
  if ((samePlace || sameJob) && score >= 0.35) {
    if (samePlace && sameJob) return 'Same place and job, similar wording';
    return samePlace ? 'Same place and similar wording' : 'Same job and similar wording';
  }
  return null;
}

/**
 * Find open tasks that look like the same work. A warning never removes or
 * merges a task; the day still schedules both rows for the user to resolve.
 */
export function detectPossibleDuplicateTasks(tasks: Task[]): DuplicateTaskWarning[] {
  const warnings: DuplicateTaskWarning[] = [];
  for (let i = 0; i < tasks.length; i++) {
    for (let j = i + 1; j < tasks.length; j++) {
      const reason = possibleDuplicateReason(tasks[i], tasks[j]);
      if (reason) {
        warnings.push({ taskIds: [tasks[i].id, tasks[j].id], reason });
      }
    }
  }
  return warnings;
}

/**
 * Keep tasks that share a place next to each other before clock times are
 * projected. Slots held by unlocated, fixed-time or waiting work stay put, so
 * this is a stable grouping, not a new capture order.
 */
export function groupOrderIdsByPlace(tasks: Task[], orderedIds: string[]): string[] {
  const byId = new Map(tasks.map((task) => [task.id, task] as const));
  const movable = orderedIds.filter((id) => {
    const task = byId.get(id);
    return task != null &&
      task.status !== 'done' &&
      !isWaitingForTrigger(task) &&
      !task.intended_time;
  });
  if (movable.length < 2) return orderedIds;

  const groups: Array<{ anchor: Task; ids: string[] }> = [];
  for (const id of movable) {
    const task = byId.get(id)!;
    const group = groups.find((candidate) => sharesPlace(candidate.anchor, task));
    if (group) group.ids.push(id);
    else groups.push({ anchor: task, ids: [id] });
  }
  const grouped = groups.flatMap((group) => group.ids);
  const movableSet = new Set(movable);
  let cursor = 0;
  return orderedIds.map((id) => (movableSet.has(id) ? grouped[cursor++] : id));
}

export function buildLiveDayPlan(params: {
  now: Date;
  openTasks: Task[];
  /** Prefer existing ordered list (capacity_first / geo / manual). */
  orderedIds?: string[];
  history: HistoricalTask[];
  runtime?: RuntimeObservations | null;
  remainingWindowMins: number;
  commitments?: Array<{ start: Date; end: Date }>;
  workEndMins?: number;
  /** Remaining task load already computed (timed + travel etc.) for status. */
  remainingWorkMins?: number;
}): LiveDayPlan {
  const now = params.now;
  const window = Math.max(0, params.remainingWindowMins);
  const commitments = params.commitments ?? [];
  const runtime = params.runtime ?? null;
  const open = params.openTasks.filter((t) => t.status !== 'done');
  // A follow-up that is still waiting for its trigger stays out of the plan.
  // Once its linked task is done it is ordinary work and is planned as such.
  const schedulableOpen = open.filter((task) => !isWaitingForTrigger(task));
  const waitingOpen = open.filter((task) => isWaitingForTrigger(task));
  const duplicateWarnings = detectPossibleDuplicateTasks(open);
  const duplicateById = new Map<string, string[]>();
  for (const warning of duplicateWarnings) {
    const [firstId, secondId] = warning.taskIds;
    duplicateById.set(firstId, [...(duplicateById.get(firstId) ?? []), secondId]);
    duplicateById.set(secondId, [...(duplicateById.get(secondId) ?? []), firstId]);
  }

  const calendarOpts = {
    remainingWindowMins: window,
    commitments,
    now,
    workEndMins: params.workEndMins,
  };

  const profiles = new Map<string, DayFitProfile>();
  const sequenceItems = schedulableOpen.map((t) => {
    const profile = profileTask(
      t,
      params.history,
      runtime?.clusters,
      runtime,
      window,
      calendarOpts
    );
    profiles.set(t.id, profile);
    return sequenceItemFromProfile({
      id: t.id,
      capacityMins: profile.capacityMins,
      urgency: profile.urgency,
      protectFromCarry: profile.protectFromCarry,
      fit: profile.fit,
      orderIndex: t.order_index,
      text: t.text,
      durationKnown: t.estimate_mins > 0,
    });
  });

  // A blocked task needs information or a constraint change, not a slice of
  // today's usable capacity. Keep it visible in the day model, but don't let
  // it force otherwise placeable work into the exception lane.
  const baseItems = sequenceItems.filter((item) => item.fit !== 'blocked');
  const baseOrdered = orderSequenceItems(baseItems);
  const baseOrderedIds = baseOrdered.map((item) => item.id);
  const baseTotalLoadMins = baseItems.reduce((sum, item) => sum + item.capacityMins, 0);
  const baseUnknownIds = baseOrdered
    .filter((item) => item.durationKnown === false)
    .map((item) => item.id);

  let order =
    params.orderedIds && params.orderedIds.length > 0
      ? params.orderedIds.filter((id) => schedulableOpen.some((t) => t.id === id))
      : baseOrderedIds.slice();

  for (const t of schedulableOpen) {
    if (!order.includes(t.id)) order.push(t.id);
  }
  // Group shared places before any clock time is projected. Capture order is
  // not travel order; the user's list stays stable, but the timeline does not
  // split one place into scattered stops.
  order = groupOrderIdsByPlace(open, order);
  // Follow-ups that still wait for a trigger remain visible after scheduled
  // work, but do not enter sequence ranking or consume today's capacity.
  for (const t of waitingOpen) {
    if (!order.includes(t.id)) order.push(t.id);
  }

  const windows: FreeWindow[] =
    params.workEndMins != null
      ? freeWindows(now, params.workEndMins, commitments)
      : window > 0
        ? [
            {
              startMs: now.getTime(),
              endMs: now.getTime() + window * 60000,
              mins: window,
            },
          ]
        : [];

  const largest = largestWindowMins(windows);

  const taskById = new Map(open.map((task) => [task.id, task]));
  const isProtectedTask = (id: string): boolean => {
    const profile = profiles.get(id);
    return !profile || profile.protectFromCarry || profile.fit?.fit === 'protect';
  };
  const isCarryEligible = (id: string): boolean => {
    const task = taskById.get(id);
    const profile = profiles.get(id);
    if (!task || !profile) return false;
    // Inferred durations are provisional, so they are never auto-carried.
    if (task.estimate_mins <= 0) return false;
    if (isProtectedTask(id)) return false;
    return profile.urgency === 'flexible' || profile.fit?.fit === 'carry_safe';
  };
  const packableIds = order.filter((id) => {
    const task = taskById.get(id);
    return task != null &&
      !isWaitingForTrigger(task) &&
      profiles.get(id)?.fit?.fit !== 'blocked';
  });
  // Protected work keeps its slot. Pack it first, then the rest in grouped
  // order. The carry list comes from this actual pack, not from a separate
  // total-length calculation.
  const explicitOrder = Boolean(params.orderedIds && params.orderedIds.length > 0);
  const packFitRank: Record<string, number> = {
    protect: 0,
    strong: 1,
    possible: 2,
    uncertain: 3,
    unknown: 4,
    needs_context: 4,
    poor: 5,
    blocked: 6,
    carry_safe: 7,
  };
  const packPriorityStep = packableIds.length + 1;
  const packItems = packableIds.map((id, index) => {
    const profile = profiles.get(id);
    // Explicit lists (Today) already carry the grouped order, so keep it.
    // Automatic lists keep the existing urgency/fit tiers and larger-first fill.
    if (explicitOrder) {
      return {
        id,
        costMins: profile?.capacityMins ?? 0,
        priority: (isProtectedTask(id) ? 0 : 1) * packPriorityStep + index,
      };
    }
    const urgencyRank = !profile || profile.protectFromCarry
      ? 0
      : profile.urgency === 'anchor'
        ? 1
        : profile.urgency === 'neutral'
          ? 2
          : 3;
    const fitRank = packFitRank[profile?.fit?.fit ?? 'unknown'] ?? 4;
    return {
      id,
      costMins: profile?.capacityMins ?? 0,
      priority: urgencyRank * 10 + fitRank,
    };
  });
  const pack = packOrderedIntoWindows(packItems, windows);
  const placedById = new Map(pack.placed.map((p) => [p.id, p]));
  const packOverflow = new Set(pack.overflowIds);
  const carryIds = packableIds.filter((id) => isCarryEligible(id) && packOverflow.has(id));
  const carrySet = new Set(carryIds);
  const packIndex = new Map(packableIds.map((id, index) => [id, index] as const));
  // Ordered sequence list follows the projected clock. Work that could not be
  // placed follows in grouped order, matching the carry/exception split.
  const sequenceOrderedIds = [...packableIds].sort((a, b) => {
    const pa = placedById.get(a);
    const pb = placedById.get(b);
    if (pa && pb) {
      return pa.startMs - pb.startMs || (packIndex.get(a) ?? 0) - (packIndex.get(b) ?? 0);
    }
    if (pa) return -1;
    if (pb) return 1;
    return (packIndex.get(a) ?? 0) - (packIndex.get(b) ?? 0);
  });

  let cumulative = 0;
  const tasks: LiveTaskPlan[] = [];
  const byId: Record<string, LiveTaskPlan> = {};

  for (const id of order) {
    const task = taskById.get(id);
    if (task && isWaitingForTrigger(task)) {
      const readiness = getTaskReadiness(task, { tasksById: taskById });
      const plan: LiveTaskPlan = {
        id,
        fit: 'unknown',
        fitLabel: FIT_LABEL.unknown,
        confidence: null,
        estimatedRemainingMins: 0,
        durationKnown: false,
        cumulativeStartMins: cumulative,
        cumulativeEndMins: cumulative,
        reason: task.trigger_condition
          ? `Waiting for: ${task.trigger_condition}`
          : readiness.blockingTaskTitle
            ? `Waiting for: ${readiness.blockingTaskTitle}`
            : 'Waiting for its context before it can be placed.',
        behaviourReason: null,
        geometryReason: null,
        protected: true,
        movable: false,
        inWindow: false,
        projectedStartMs: null,
        projectedEndMs: null,
        preferredDayPart: null,
        duplicateOfIds: duplicateById.get(id) ?? [],
      };
      tasks.push(plan);
      byId[id] = plan;
      continue;
    }
    const profile = profiles.get(id);
    if (!profile) continue;
    const durationKnown = (task?.estimate_mins ?? 0) > 0;
    const cap = Math.max(0, profile.capacityMins);
    const fit = (profile.fit?.fit ?? 'unknown') as FitState;
    const placement = placedById.get(id);
    const inWindow = cap > 0 && placement != null && !packOverflow.has(id);

    // Pack failure mode for reasons
    let packFail: 'none' | 'no_window' | 'fragmented' = 'none';
    if (!inWindow && cap > 0) {
      packFail =
        largest > 0 && cap > largest + 5 ? 'fragmented' : 'no_window';
    }

    // Presentation fit preserves behavioural evidence; packing is reported separately.
    let presentFit = fit;
    if (carrySet.has(id) && !profile.protectFromCarry && fit !== 'poor') {
      presentFit = 'carry_safe';
    } else {
      // First-fit is a projection, not a same-day/defer verdict. Preserve
      // learned fit semantics when geometry cannot place an otherwise relevant task.
      if (fit === 'blocked') presentFit = 'blocked';
      if (fit === 'protect') presentFit = 'protect';
    }
    // A learned tendency to defer must not leave work unplaced when a real
    // free block is available. Geometry wins; history remains an explanation.
    if (inWindow && fit === 'poor') presentFit = 'possible';

    const start = cumulative;
    cumulative += cap;

    const behaviourReason = learnedBehaviourReason(profile);
    const taskGeometryReason = carrySet.has(id) || fit === 'poor' ? null : packGeometryReason(packFail, largest, cap);
    const reason = carrySet.has(id) && !profile.protectFromCarry
      ? 'Your learned work pattern suggests this is a safe candidate to move out of today.'
      : fit === 'poor' && inWindow
        ? 'Placed in an available block. Your history suggests this work often moves, but there is room today.'
        : humanReason(profile, inWindow, packFail, largest, cap);
    // Optional: append projected time when packed and useful
    let finalReason = reason;
    if (inWindow && placement && placement.windowIndex >= 0 && placement.costMins > 0) {
      const clock = formatClock(placement.startMs);
      if (!reason.includes(clock)) {
        // Keep primary reason; clock is structural not chatty
        finalReason =
          presentFit === 'protect' || presentFit === 'strong' || presentFit === 'possible'
            ? reason
            : reason;
      }
    }

    const plan: LiveTaskPlan = {
      id,
      fit: presentFit,
      fitLabel: FIT_LABEL[presentFit] ?? 'Not enough evidence',
      confidence: profile.fit?.confidence ?? null,
      estimatedRemainingMins: cap,
      durationKnown,
      cumulativeStartMins: start,
      cumulativeEndMins: cumulative,
      reason: finalReason,
      behaviourReason,
      geometryReason: taskGeometryReason,
      protected: profile.protectFromCarry || fit === 'protect',
      movable:
        carrySet.has(id) ||
        fit === 'carry_safe' ||
        profile.urgency === 'flexible',
      inWindow,
      projectedStartMs: placement && inWindow ? placement.startMs : null,
      projectedEndMs: placement && inWindow ? placement.endMs : null,
      preferredDayPart: profile.learnedDayPart ?? null,
      duplicateOfIds: duplicateById.get(id) ?? [],
    };
    tasks.push(plan);
    byId[id] = plan;
  }

  const fitsIds = tasks
    .filter(
      (t) =>
        t.inWindow &&
        t.fit !== 'blocked'
    )
    .map((t) => t.id);
  const uncertainIds = tasks
    .filter(
      (t) =>
        !isWaitingForTrigger(taskById.get(t.id)) &&
        (t.fit === 'uncertain' ||
          t.fit === 'unknown' ||
          t.fit === 'needs_context')
    )
    .map((t) => t.id);
  const movableIds = tasks
    .filter((t) => t.movable && !t.protected)
    .map((t) => t.id);
  // An inferred duration may support provisional placement, but it is not
  // strong enough to label an unplaced task as definite overflow.
  const overflowIds = tasks
    .filter(
      (t) =>
        t.durationKnown &&
        t.estimatedRemainingMins > 0 &&
        !t.inWindow &&
        t.fit !== 'blocked'
    )
    .map((t) => t.id);

  // Inferred durations participate in provisional placement and capacity.
  // durationKnown remains a separate signal for honest UI labelling.
  const fittingSet = new Set(fitsIds);
  const plannedTaskMins = tasks.reduce(
    (s, t) => s + (fittingSet.has(t.id) ? t.estimatedRemainingMins : 0),
    0
  );
  const remainingWorkMins = params.remainingWorkMins ?? baseTotalLoadMins;

  let status: LiveDayStatus;
  if (schedulableOpen.length === 0 || plannedTaskMins <= 0) status = 'clear';
  else if (
    remainingWorkMins > window + 15 ||
    overflowIds.length > fitsIds.length
  )
    status = 'overloaded';
  else if (remainingWorkMins > window * 0.85 || overflowIds.length > 0)
    status = 'tight';
  else status = 'comfortable';

  // Work that still waits for a trigger is never the next task.
  const plannedPlans = tasks.filter((t) => !isWaitingForTrigger(taskById.get(t.id)));
  const nextPlacedTask = plannedPlans
    .filter((t) => t.inWindow && t.projectedStartMs != null)
    .sort((a, b) => (a.projectedStartMs ?? 0) - (b.projectedStartMs ?? 0))[0];
  const nextTaskId =
    nextPlacedTask?.id ??
    plannedPlans.find((t) => t.fit === 'protect')?.id ??
    plannedPlans[0]?.id ??
    null;

  const dayRead =
    status === 'clear'
      ? "You're clear for the rest of today."
      : status === 'overloaded'
        ? 'Remaining work no longer fits the free blocks in the day.'
        : status === 'tight'
          ? 'The remainder is getting tight against real free time.'
          : 'The remaining work looks workable in the free blocks from here.';

  return {
    now,
    availableMins: window,
    remainingWorkMins,
    plannedTaskMins,
    fitsIds,
    uncertainIds,
    movableIds,
    overflowIds,
    nextTaskId,
    status,
    tasks,
    byId,
    sequence: {
      orderedIds: sequenceOrderedIds,
      fitsIds,
      unknownIds: baseUnknownIds,
      carryIds,
      totalLoadMins: baseTotalLoadMins,
      remainingWindowMins: window,
      reasons: carryIds.length > 0
        ? [`carry ${carryIds.length} flexible item(s) to free capacity`]
        : baseTotalLoadMins > window
          ? ['day over capacity; nothing safe to auto-carry']
          : [],
    },
    duplicateWarnings,
    pack,
    freeWindows: windows,
    dayRead,
    minsToNextCommitment: minsToNextCommitment(now, commitments),
  };
}
