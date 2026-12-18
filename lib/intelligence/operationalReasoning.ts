/**
 * Universal operational reasoning — one deterministic pipeline.
 *
 * One bounded Universal Context Snapshot goes in. One read-only reasoning
 * result comes out. The same evidence therefore produces the same operational
 * reasoning on every surface (CPU interaction, Claude/MCP day read, tests).
 *
 * Ownership:
 *   1. Pass 4 (`buildUniversalOperationalAssessment`) owns coordination of
 *      fixed commitments, overlaps, transitions and stored links.
 *   2. Thinking V3 (`buildLiveDayPlan`) owns fit, packing and day status when a
 *      day window is supplied.
 *   3. Specialist domains (Tasks, Jobs, Meetings, Calendar, Travel) stay
 *      authoritative for their own records. This module only reports what
 *      their bounded slices contain.
 *   4. An LLM may read this result. It may never override it.
 *
 * No writes. No route invention. No invented confidence. A missing input is
 * reported as unavailable, never as "clear".
 */

import type { UniversalContextSnapshot } from '@/lib/cpu/context/contract';
import type { HistoricalTask } from '@/lib/taskIntelligence';
import type { RuntimeObservations } from '@/lib/thinking/runtimeObservations';
import type { Task } from '@/lib/taskTypes';
import {
  buildUniversalOperationalAssessment,
  type UniversalOperationalAssessment,
} from './operationalAssessment';
import { buildLiveDayPlan, type LiveDayStatus } from '@/lib/thinking/v3/liveDay';

export type ReasoningDomain =
  | 'tasks'
  | 'jobs'
  | 'meetings'
  | 'calendar'
  | 'travel';

export type DomainReasoningContribution = {
  domain: ReasoningDomain;
  /** What the bounded slice can support. */
  coverage: 'complete' | 'partial' | 'unavailable';
  availability: 'available' | 'partial' | 'unavailable';
  knownCount: number | null;
  loadedCount: number;
  omittedCount: number;
  /** Deterministic facts this domain contributes to the shared assessment. */
  facts: string[];
  /** Records in this slice that carry an explicit conflict. */
  conflictingIds: string[];
  /** Stored Job links from this domain that resolve inside the snapshot. */
  linkedJobIds: string[];
  /** This domain's own engine keeps write authority. */
  authority: 'deterministic_domain_engine';
  mayMutate: false;
};

export type V3DayReasoning = {
  /** Thinking V3 was given a day window and could reason about fit. */
  supplied: boolean;
  status: LiveDayStatus | 'unavailable';
  reason: string | null;
  availableMins: number | null;
  remainingWorkMins: number | null;
  plannedTaskMins: number | null;
  fitsCount: number;
  overflowCount: number;
  uncertainCount: number;
  freeWindowMins: number;
  durationKnownCount: number;
  /** Freshness of the evidence clock V3 reasoned with. */
  asOf: string | null;
  timeZone: string | null;
  freshness: 'supplied' | 'unknown';
};

export type OperationalReasoningInput = {
  snapshot: UniversalContextSnapshot;
  day: string;
  timeZone: string;
  /**
   * Clock for V3 packing, expressed as a wall clock in `timeZone`: the Date's
   * UTC fields must equal the zone's local wall time. Without it, V3 day
   * reasoning stays unavailable.
   */
  now?: Date | null;
  /** Remaining usable work window in the day. */
  remainingWindowMins?: number | null;
  workEndMins?: number | null;
  history?: HistoricalTask[];
  runtime?: RuntimeObservations | null;
};

export type OperationalReasoningConsensus = {
  status: 'clear' | 'attention' | 'incomplete' | 'unknown';
  reasons: string[];
  conflictCount: number;
  unverifiableCount: number;
  overflowCount: number;
  coverage: 'complete' | 'partial' | 'unavailable';
};

export type OperationalReasoning = {
  schemaVersion: 1;
  authority: 'read_only';
  day: string;
  timeZone: string;
  asOf: string;
  operationalAssessment: UniversalOperationalAssessment;
  v3Day: V3DayReasoning;
  domains: Record<ReasoningDomain, DomainReasoningContribution>;
  consensus: OperationalReasoningConsensus;
  ownership: {
    v1: string;
    v2: string;
    v3: string;
    llm: 'advisory_only_never_authoritative';
  };
  notes: string[];
};

const DOMAINS: ReasoningDomain[] = ['tasks', 'jobs', 'meetings', 'calendar', 'travel'];

function domainCoverage(
  availability: 'available' | 'partial' | 'unavailable',
  knownCount: number | null,
  loadedCount: number,
  omittedCount: number,
): DomainReasoningContribution['coverage'] {
  if (availability === 'unavailable') return 'unavailable';
  if (
    availability === 'available' &&
    knownCount != null &&
    omittedCount === 0 &&
    knownCount === loadedCount
  ) {
    return 'complete';
  }
  return 'partial';
}

function snapshotTaskToTask(
  task: UniversalContextSnapshot['slices']['tasks']['items'][number],
): Task {
  // Only the fields the deterministic V3 day engine reads are projected. This
  // is an adapter, not a second interpretation of the task.
  return {
    id: task.id,
    text: task.text,
    original_input: null,
    status: task.status === 'done' ? 'done' : task.status === 'active' ? 'active' : 'pending',
    estimate_mins: task.estimateMins ?? 0,
    logged_mins: 0,
    actual_mins: null,
    location_text: task.locationText ?? null,
    lat: null,
    lng: null,
    job_id: task.jobId ?? null,
    created_at: new Date(0).toISOString(),
    completed_at: null,
    due_today: Boolean(task.dueDate && task.dueDate.slice(0, 10) === task.surfaceDate?.slice(0, 10)),
    due_date: task.dueDate ?? null,
    surface_date: task.surfaceDate ?? null,
    intended_time: task.intendedTime ?? null,
    order_index: 0,
    source: 'planned',
    time_role: task.timeRole ?? null,
    trigger_condition: null,
  } as Task;
}

/**
 * Map an instant to the same wall clock the caller's `now` uses. V3 packing is
 * wall-clock arithmetic, so commitments and `now` must share one frame.
 */
export function toWallClockDate(instant: Date, timeZone: string): Date {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(instant);
    const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);
    return new Date(Date.UTC(value('year'), value('month') - 1, value('day'), value('hour'), value('minute')));
  } catch {
    return instant;
  }
}

/**
 * Re-express a UTC-field wall clock as a Date whose local fields carry the
 * same clock. The V3 day engine is civil-time based and reads local getters,
 * so handing it wall-clock UTC fields would make the result depend on the
 * machine's time zone.
 */
function toLocalCivilTime(date: Date): Date {
  return new Date(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
    date.getUTCHours(),
    date.getUTCMinutes(),
    date.getUTCSeconds(),
    date.getUTCMilliseconds(),
  );
}

function commitmentsFromSnapshot(snapshot: UniversalContextSnapshot, timeZone: string) {
  const meetings = snapshot.slices.meetings.items
    .filter((meeting) => Boolean(meeting.startAt) && Number(meeting.durationMins ?? 0) > 0)
    .filter((meeting) => !['cancelled', 'completed', 'no_show'].includes((meeting.status ?? '').toLowerCase()))
    .map((meeting) => {
      const start = toWallClockDate(new Date(meeting.startAt as string), timeZone);
      const end = meeting.endAt
        ? toWallClockDate(new Date(meeting.endAt), timeZone)
        : new Date(start.getTime() + Number(meeting.durationMins) * 60000);
      return { start, end };
    });
  const events = snapshot.slices.calendar.items
    .filter((event) => !event.allDay)
    .filter((event) => !['cancelled', 'declined'].includes((event.status ?? '').toLowerCase()))
    .map((event) => ({
      start: toWallClockDate(new Date(event.startAt), timeZone),
      end: toWallClockDate(new Date(event.endAt ?? event.startAt), timeZone),
    }))
    .filter((commitment) =>
      Number.isFinite(commitment.start.getTime()) &&
      Number.isFinite(commitment.end.getTime()) &&
      commitment.end.getTime() > commitment.start.getTime()
    );
  return [...meetings, ...events]
    .filter((commitment) =>
      Number.isFinite(commitment.start.getTime()) && Number.isFinite(commitment.end.getTime())
    )
    .map((commitment) => ({
      start: toLocalCivilTime(commitment.start),
      end: toLocalCivilTime(commitment.end),
    }));
}

function buildV3DayReasoning(
  input: OperationalReasoningInput,
  assessment: UniversalOperationalAssessment,
): V3DayReasoning {
  const unavailable = (reason: string): V3DayReasoning => ({
    supplied: false,
    status: 'unavailable',
    reason,
    availableMins: null,
    remainingWorkMins: null,
    plannedTaskMins: null,
    fitsCount: 0,
    overflowCount: 0,
    uncertainCount: 0,
    freeWindowMins: 0,
    durationKnownCount: 0,
    asOf: input.runtime?.asOf ?? null,
    timeZone: input.runtime?.timeZone ?? null,
    freshness: 'unknown',
  });

  if (!input.now) {
    return unavailable('No clock was supplied, so fit and packing were not assessed.');
  }
  if (input.remainingWindowMins == null) {
    return unavailable('No day window was supplied, so V3 fit was not assessed.');
  }

  const openTasks = input.snapshot.slices.tasks.items
    .filter((task) => task.status !== 'done')
    .filter((task) => {
      const surface = task.surfaceDate?.slice(0, 10) ?? null;
      const due = task.dueDate?.slice(0, 10) ?? null;
      if (surface && surface > input.day) return false;
      if (due && due > input.day) return false;
      return true;
    })
    .map(snapshotTaskToTask);
  const plan = buildLiveDayPlan({
    now: toLocalCivilTime(input.now),
    openTasks,
    history: input.history ?? [],
    runtime: input.runtime ?? null,
    remainingWindowMins: input.remainingWindowMins,
    commitments: commitmentsFromSnapshot(input.snapshot, input.timeZone),
    workEndMins: input.workEndMins ?? undefined,
  });

  return {
    supplied: true,
    status: plan.status,
    reason: plan.dayRead,
    availableMins: plan.availableMins,
    remainingWorkMins: plan.remainingWorkMins,
    plannedTaskMins: plan.plannedTaskMins,
    fitsCount: plan.fitsIds.length,
    overflowCount: plan.overflowIds.length,
    uncertainCount: plan.uncertainIds.length,
    freeWindowMins: plan.freeWindows.reduce((sum, window) => sum + window.mins, 0),
    durationKnownCount: plan.tasks.filter((task) => task.durationKnown).length,
    asOf: input.runtime?.asOf ?? null,
    timeZone: input.runtime?.timeZone ?? input.timeZone,
    freshness: input.runtime?.asOf ? 'supplied' : 'unknown',
  };
}

function domainContributions(
  snapshot: UniversalContextSnapshot,
  assessment: UniversalOperationalAssessment,
): Record<ReasoningDomain, DomainReasoningContribution> {
  const linkedJobs = (domain: ReasoningDomain) =>
    [...new Set(
      assessment.relationships
        .filter((relation) =>
          domain === 'tasks' ? relation.sourceKind === 'task'
            : domain === 'meetings' ? relation.sourceKind === 'meeting'
              : domain === 'travel' ? relation.sourceKind === 'travel_stop'
                : false
        )
        .map((relation) => relation.targetId)
    )];

  const out = {} as Record<ReasoningDomain, DomainReasoningContribution>;
  for (const domain of DOMAINS) {
    const slice = snapshot.slices[domain] as unknown as {
      availability: 'available' | 'partial' | 'unavailable';
      items: Array<{ id: string }>;
      knownCount: number | null;
      omittedCount: number;
    };
    const facts: string[] = [];
    const conflictingIds = [
      ...new Set(
        assessment.conflicts
          .filter((conflict) => conflict.kind === 'overlap')
          .flatMap((conflict) => conflict.affectedIds)
          .filter((id) => slice.items.some((item) => item.id === id))
      ),
    ];
    if (domain === 'travel') {
      const trip = snapshot.slices.travel.items[0];
      if (trip) {
        facts.push(`active_trip=${trip.tripId}`);
        facts.push(`trip_time_zone=${trip.timeZone ?? 'unknown'}`);
        facts.push(`trip_stops=${(trip.stops ?? []).length}`);
      }
    }
    if (domain === 'tasks') {
      const open = snapshot.slices.tasks.items.filter((task) => task.status !== 'done');
      const timed = open.filter((task) => Boolean(task.intendedTime));
      facts.push(`open_tasks=${open.length}`);
      facts.push(`timed_open_tasks=${timed.length}`);
      facts.push(
        `duration_known=${open.filter((task) =>
          task.durationKnown ?? (task.remainingMins ?? task.estimateMins) != null
        ).length}`,
      );
    }
    if (domain === 'jobs') {
      facts.push(`jobs_loaded=${slice.items.length}`);
      facts.push(`date_only_jobs=${assessment.dateOnlyJobs.length}`);
    }
    if (domain === 'meetings') {
      facts.push(`meetings_loaded=${slice.items.length}`);
    }
    if (domain === 'calendar') {
      facts.push(`calendar_events_loaded=${slice.items.length}`);
    }
    if (conflictingIds.length > 0) facts.push(`explicit_overlaps=${conflictingIds.length}`);
    facts.push(`unresolved_job_links=${assessment.unresolvedJobLinks.filter((link) =>
      domain === 'tasks' ? link.sourceKind === 'task'
        : domain === 'meetings' ? link.sourceKind === 'meeting'
          : domain === 'travel' ? link.sourceKind === 'travel_stop'
            : false
    ).length}`);

    out[domain] = {
      domain,
      coverage: domainCoverage(slice.availability, slice.knownCount, slice.items.length, slice.omittedCount),
      availability: slice.availability,
      knownCount: slice.knownCount,
      loadedCount: slice.items.length,
      omittedCount: slice.omittedCount,
      facts,
      conflictingIds,
      linkedJobIds: linkedJobs(domain),
      authority: 'deterministic_domain_engine',
      mayMutate: false,
    };
  }
  return out;
}

/** Minutes since midnight on a wall-clock Date (UTC fields carry the clock). */
export function wallClockMinutes(date: Date): number {
  return date.getUTCHours() * 60 + date.getUTCMinutes();
}

/** Convert a UTC-field wall clock in a zone to its real UTC instant. */
function wallClockToRealIso(date: Date, timeZone: string): string {
  const target = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds());
  let guess = target;
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    });
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const parts = Object.fromEntries(formatter.formatToParts(new Date(guess)).filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
      const correction = target - Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
      guess += correction;
      if (correction === 0) break;
    }
  } catch { /* keep the input instant */ }
  return new Date(guess).toISOString();
}

/**
 * Assemble one read-only operational reasoning result from one snapshot.
 * Same snapshot + same inputs ⇒ byte-identical output.
 */
export function buildOperationalReasoning(
  input: OperationalReasoningInput,
): OperationalReasoning {
  const assessment = buildUniversalOperationalAssessment(input.snapshot, {
    day: input.day,
    timeZone: input.timeZone,
  });
  const v3Day = buildV3DayReasoning(input, assessment);
  const domains = domainContributions(input.snapshot, assessment);

  const conflicts = assessment.summary.overlapConflicts + assessment.summary.transitionConflicts;
  const unverifiable = assessment.summary.unverifiableTransitions;
  const reasons: string[] = [];
  if (assessment.coverage.status === 'unavailable') {
    reasons.push('No domain slice is available, so no operational conclusion is possible.');
  } else if (!assessment.coverage.complete) {
    reasons.push('Coverage is partial, so a domain cannot be called empty or clear.');
  }
  if (conflicts > 0) {
    reasons.push(`${conflicts} explicit conflict(s) between fixed commitments or transitions.`);
  }
  if (unverifiable > 0) {
    reasons.push(`${unverifiable} transition(s) cannot be verified from stored route evidence.`);
  }
  if (v3Day.supplied) {
    reasons.push(`V3 day status is ${v3Day.status}.`);
    if (v3Day.overflowCount > 0) {
      reasons.push(`${v3Day.overflowCount} task(s) have no contiguous free window.`);
    }
  } else {
    reasons.push(v3Day.reason ?? 'V3 day reasoning was not supplied.');
  }

  const status: OperationalReasoningConsensus['status'] =
    assessment.coverage.status === 'unavailable'
      ? 'unknown'
      : !assessment.coverage.complete || !v3Day.supplied
        ? 'incomplete'
        : conflicts > 0 || v3Day.overflowCount > 0
          ? 'attention'
          : 'clear';

  return {
    schemaVersion: 1,
    authority: 'read_only',
    day: input.day,
    timeZone: input.timeZone,
    // A reasoning result must say when it was assembled. The caller supplies
    // the clock; this module never reads one on its own.
    asOf: input.now ? wallClockToRealIso(input.now, input.timeZone) : new Date(0).toISOString(),
    operationalAssessment: assessment,
    v3Day,
    domains,
    consensus: {
      status,
      reasons,
      conflictCount: conflicts,
      unverifiableCount: unverifiable,
      overflowCount: v3Day.overflowCount,
      coverage: assessment.coverage.status,
    },
    ownership: {
      v1: 'Outcome ledger, duration quality and calibration: lib/thinking/*.',
      v2: 'Observation and ranking explanations only: lib/thinking/v2/*. It does not decide fit.',
      v3: 'Fit, packing, personal model and day status: lib/thinking/v3/*, coordinated here.',
      llm: 'advisory_only_never_authoritative',
    },
    notes: [
      'Read-only coordination. No record was created, moved or deleted.',
      'Specialist domain engines keep their own write authority.',
      'Unknown route or timing evidence stays unknown.',
      'An LLM may read this result but may not override it.',
    ],
  };
}
