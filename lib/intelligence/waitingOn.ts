/**
 * Waiting-on, follow-up and closure reading.
 *
 * One deterministic path for the Waiting screen, the waiting API, Today and
 * the read-only MCP tools. It builds on the shared NZ date parser and
 * dayIntelligence. It never invents a date, a reply, a completion or a time
 * limit, and it never writes. A wait closes only on stored evidence, records
 * why and when it closed, and never reopens from an older signal. A follow-up
 * is suggested only when the stored follow-up date is due. The owner confirms
 * any task, email draft or message.
 */

import { findNzDateTimes } from '@/lib/capture/nzDateTime';
import { shortDateLabel } from '@/lib/intelligence/dayIntelligence';

export type WaitKind = 'quote' | 'email' | 'team_task' | 'meeting_ask' | 'other';
export type FollowUpKind = 'task' | 'email' | 'message';
export type WaitSourceType = 'job' | 'task' | 'meeting' | 'offer' | 'assignment' | 'other';

export const WAIT_KINDS: WaitKind[] = ['quote', 'email', 'team_task', 'meeting_ask', 'other'];
export const FOLLOW_UP_KINDS: FollowUpKind[] = ['task', 'email', 'message'];
export const WAIT_SOURCE_TYPES: WaitSourceType[] = ['job', 'task', 'meeting', 'offer', 'assignment', 'other'];

export const WAIT_KIND_LABELS: Record<WaitKind, string> = {
  quote: 'Quote sent',
  email: 'Reply email',
  team_task: 'Team handout',
  meeting_ask: 'Meeting ask',
  other: 'Follow-up',
};

/** Sensible defaults, shown as defaults only. They never trigger a late line. */
export const DEFAULT_WAIT_DAYS: Record<WaitKind, number> = {
  email: 5,
  quote: 7,
  team_task: 3,
  meeting_ask: 7,
  other: 5,
};

export type WaitPerson = {
  /** Stable identity: user UUID for team work, normalized name for a client or attendee. */
  key: string;
  name: string;
};

export type WaitPersonRef = WaitPerson & { kind: WaitKind };

export type WaitPersonOverride = {
  key: string;
  name?: string | null;
  kind: WaitKind;
  normalDays: number;
};

export type WaitTimingTrend = 'faster' | 'slower' | 'steady';
export type WaitRoute = 'email' | 'task' | 'call' | 'meeting';
export const WAIT_ROUTES: WaitRoute[] = ['email', 'task', 'call', 'meeting'];
export const WAIT_ROUTE_LABELS: Record<WaitRoute, string> = {
  email: 'Email',
  task: 'Team task or message',
  call: 'Phone call',
  meeting: 'Meeting ask',
};

export type WaitRouteOverride = {
  key: string;
  name?: string | null;
  kind: WaitKind;
  route: WaitRoute;
};

export type WaitRouteSample = {
  kind: WaitKind;
  route: WaitRoute;
  closedOn?: string | null;
  personKey?: string | null;
  personName?: string | null;
};

export type WaitRouteTiming = {
  kind: WaitKind;
  label: string;
  route: WaitRoute | null;
  source: 'learned' | 'none';
  sampleCount: number;
  routeCounts: Partial<Record<WaitRoute, number>>;
  recentSampleCount: number;
};

export type PersonRouteTiming = {
  key: string;
  name: string;
  kind: WaitKind;
  kindLabel: string;
  route: WaitRoute | null;
  source: 'override' | 'learned' | 'kind' | 'none';
  sampleCount: number;
  routeCounts: Partial<Record<WaitRoute, number>>;
  recentSampleCount: number;
  kindRoute: WaitRoute | null;
  kindSource: 'learned' | 'none';
  overrideRoute: WaitRoute | null;
};

export type WaitRouteSuggestion = {
  route: WaitRoute;
  label: string;
  reason: string;
  nextStep: string;
  source: 'person_override' | 'person_learned' | 'kind_learned';
  sampleCount: number;
  ownerConfirms: true;
};

export type WaitWindowSlot = 'morning' | 'afternoon' | 'evening' | 'night';
export const WAIT_WINDOW_SLOTS: WaitWindowSlot[] = ['morning', 'afternoon', 'evening', 'night'];
export const WAIT_WINDOW_LABELS: Record<WaitWindowSlot, string> = {
  morning: 'morning',
  afternoon: 'afternoon',
  evening: 'evening',
  night: 'night',
};
export const WAIT_WINDOW_RANGE_LABELS: Record<WaitWindowSlot, string> = {
  morning: '07:00–12:00',
  afternoon: '12:00–17:00',
  evening: '17:00–20:00',
  night: '20:00–07:00',
};
export const WAIT_WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export type WaitWindowOverride = {
  key: string;
  name?: string | null;
  kind: WaitKind;
  weekday: number | null;
  slot: WaitWindowSlot;
};

export type WaitWindowSample = {
  kind: WaitKind;
  weekday: number;
  minute: number;
  personKey?: string | null;
  personName?: string | null;
};

export type WaitWindowTiming = {
  kind: WaitKind;
  label: string;
  slot: WaitWindowSlot | null;
  weekday: number | null;
  weekdaysOnly: boolean;
  source: 'learned' | 'none';
  sampleCount: number;
  slotCounts: Partial<Record<WaitWindowSlot, number>>;
};

export type PersonWindowTiming = {
  key: string;
  name: string;
  kind: WaitKind;
  kindLabel: string;
  slot: WaitWindowSlot | null;
  weekday: number | null;
  weekdaysOnly: boolean;
  source: 'override' | 'learned' | 'kind' | 'none';
  sampleCount: number;
  kindSlot: WaitWindowSlot | null;
  kindWeekday: number | null;
  kindWeekdaysOnly: boolean;
  kindSource: 'learned' | 'none';
  overrideWeekday: number | null;
  overrideSlot: WaitWindowSlot | null;
};

export type WaitWindowSuggestion = {
  weekday: number;
  slot: WaitWindowSlot;
  label: string;
  reason: string;
  source: 'person_override' | 'person_learned' | 'kind_learned';
  sampleCount: number;
  ownerConfirms: true;
  /** Local YYYY-MM-DD of the next good window in NZ time. */
  startDate: string;
  startMinute: number;
  endMinute: number;
};

export type AskWindowSuggestion = {
  /** Recorded wait id for the ask that is ready to go out. */
  waitId: string;
  person: WaitPerson | null;
  personName: string;
  kind: WaitKind;
  kindLabel: string;
  /** What the owner will ask about. */
  ask: string;
  weekday: number;
  slot: WaitWindowSlot;
  label: string;
  /** Plain why line, for example "Morgan answers on Tuesday mornings." */
  reason: string;
  nextStep: string;
  line: string;
  source: 'person_override' | 'person_learned' | 'kind_learned';
  sampleCount: number;
  ownerConfirms: true;
  startDate: string;
  startMinute: number;
  endMinute: number;
};

export type WaitDurationSample = {
  kind: WaitKind;
  /** Whole calendar days between opening and closing a real wait. */
  days: number;
  /** Local date the wait closed, YYYY-MM-DD. Used to weight recent waits more. */
  closedOn?: string | null;
  /** Who the wait was with, when the stored source identifies them. */
  personKey?: string | null;
  personName?: string | null;
};

export type PersonWaitTiming = {
  key: string;
  name: string;
  kind: WaitKind;
  kindLabel: string;
  normalDays: number;
  source: 'learned' | 'override' | 'kind';
  sampleCount: number;
  rangeMinDays: number | null;
  rangeMaxDays: number | null;
  wideVariation: boolean;
  learnedDays: number | null;
  overrideDays: number | null;
  kindNormalDays: number;
  kindSource: WaitTiming['source'];
  /** Normal from all waits, without recent weighting. */
  overallNormalDays: number;
  /** Normal with recent waits weighted more. */
  recentNormalDays: number;
  /** Closed waits in the recent window (last 180 days). */
  recentSampleCount: number;
  trend: WaitTimingTrend;
  /** True only when recent waits clearly changed the effective normal. */
  recentUsed: boolean;
};

export type WaitTiming = {
  kind: WaitKind;
  label: string;
  normalDays: number;
  source: 'learned' | 'override' | 'default';
  sampleCount: number;
  rangeMinDays: number | null;
  rangeMaxDays: number | null;
  wideVariation: boolean;
  /** Normal from all waits, without recent weighting. */
  overallNormalDays: number;
  /** Normal with recent waits weighted more. */
  recentNormalDays: number;
  /** Closed waits in the recent window (last 180 days). */
  recentSampleCount: number;
  trend: WaitTimingTrend;
  /** True only when recent waits clearly changed the effective normal. */
  recentUsed: boolean;
};

export type WaitTimingInput = {
  /** Optional local-zone history. When absent, closed records are measured by date. */
  history?: WaitDurationSample[];
  overrides?: Partial<Record<WaitKind, number>>;
  personOverrides?: WaitPersonOverride[];
  personRouteOverrides?: WaitRouteOverride[];
  personWindowOverrides?: WaitWindowOverride[];
  /** Optional route history. When absent, routes come from real closed waits. */
  routeHistory?: WaitRouteSample[];
  /** Optional reply-window history. When absent, it comes from real close times. */
  windowHistory?: WaitWindowSample[];
  /** Local reading date, YYYY-MM-DD, used to age closed waits for recency. */
  today?: string;
};

export type WaitClosureReason =
  | 'owner_closed'
  | 'reply_email'
  | 'team_task_accepted'
  | 'team_task_declined'
  | 'team_task_cancelled'
  | 'team_task_completed'
  | 'handover_completed'
  | 'handover_cancelled'
  | 'quote_accepted'
  | 'quote_declined'
  | 'meeting_completed';

export type WaitingRecord = {
  id: string;
  title: string;
  kind: WaitKind;
  waitingOn: string;
  sinceDate: string | null;
  followUpOn: string | null;
  followUpDefault: FollowUpKind | null;
  note: string | null;
  sourceType: WaitSourceType | null;
  sourceId: string | null;
  followUpTaskId: string | null;
  resolvedAt: string | null;
  createdAt: string;
  /** Who the wait is with, resolved from the stored job, team or meeting row. */
  person?: WaitPerson | null;
  /** Optional link to a Job, resolved by the loader from the source row. */
  jobId?: string | null;
  /** Persisted closure fields. A closed row is never reopened by a stale signal. */
  closedAt?: string | null;
  closedReason?: WaitClosureReason | null;
  closedEvidence?: unknown;
  outcome?: 'accepted' | 'declined' | null;
  outcomeAt?: string | null;
  /** Set after the one ask-window suggestion reaches Today. */
  askWindowSeenAt?: string | null;
  /** Set when the owner confirms the suggested ask window. */
  askWindowConfirmedAt?: string | null;
};

export type InferredOffer = {
  id: string;
  title: string;
  waitingOn: string;
  sinceDate: string;
  /** pending = waiting for the teammate to answer; accepted = pushed task still open. */
  offerState: 'pending' | 'accepted';
  jobId?: string | null;
  person?: WaitPerson | null;
};

export type InferredAssignment = {
  id: string;
  kind: 'job' | 'meeting';
  title: string;
  waitingOn: string;
  sinceDate: string;
  jobId?: string | null;
  person?: WaitPerson | null;
};

export type EmailReplyEvidence = {
  id: string;
  fromAddress: string;
  subject: string | null;
  /** Used only while matching a wait; never returned in tool results. */
  body?: string | null;
  receivedAt: string;
  /** Workspace-local date of receivedAt, YYYY-MM-DD. */
  receivedDate: string;
  /** Linked task or wait id when known; metadata only. */
  linkedTaskId?: string | null;
};

export type OfferEvidence = {
  id: string;
  title: string;
  waitingOn: string;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled';
  createdAt?: string | null;
  resolvedAt?: string | null;
  jobId?: string | null;
  person?: WaitPerson | null;
  resultingTaskId?: string | null;
  taskStatus?: string | null;
  taskCompletedAt?: string | null;
};

export type AssignmentEvidence = {
  id: string;
  kind: 'job' | 'meeting';
  title: string;
  waitingOn: string;
  status: 'open' | 'cancelled';
  createdAt?: string | null;
  doneAt?: string | null;
  cancelledAt?: string | null;
  jobId?: string | null;
  person?: WaitPerson | null;
};

export type MeetingEvidence = {
  id: string;
  text: string;
  status: string | null;
  jobId?: string | null;
  completedAt?: string | null;
  /** Stored meeting attendees, used to name who a meeting ask is with. */
  participants?: string[];
};

export type WaitingEvidence = {
  replies?: EmailReplyEvidence[];
  offers?: OfferEvidence[];
  assignments?: AssignmentEvidence[];
  meetings?: MeetingEvidence[];
  /** Open task text per Job, from the real task ledger. */
  nextTaskByJob?: Record<string, string | null>;
  /** Next real step on Today, from the shared what-next engine. */
  nextOnToday?: string | null;
};

export type FollowUpSuggestion =
  | {
      kind: 'task';
      label: string;
      taskText: string;
      ownerConfirms: true;
    }
  | {
      kind: 'email';
      label: string;
      subject: string;
      body: string;
      ownerConfirms: true;
    }
  | {
      kind: 'message';
      label: string;
      text: string;
      ownerConfirms: true;
    }
  | {
      kind: 'call';
      label: string;
      callText: string;
      ownerConfirms: true;
    }
  | {
      kind: 'meeting';
      label: string;
      meetingText: string;
      ownerConfirms: true;
    };

export type WaitingItem = {
  id: string;
  recorded: boolean;
  kind: WaitKind;
  sourceType: WaitSourceType | null;
  sourceId: string | null;
  title: string;
  waitingOn: string;
  /** Person or client this wait is with, resolved from stored data. */
  person: WaitPerson | null;
  timingBasis: 'person_override' | 'person_learned' | 'kind_override' | 'kind_learned' | 'default';
  normalDays: number;
  sinceDate: string | null;
  sinceLabel: string;
  followUpOn: string | null;
  followUpStatus: 'due' | 'scheduled' | 'no_date' | 'late';
  nextStep: string;
  openDays: number | null;
  /** True only when learned history or an owner setting says this wait is late. */
  late: boolean;
  /** One quiet timing line when the wait is open longer than normal, else null. */
  lateLine: string | null;
  /** One plain line for the screen and an agent: no guilt and no inflated count. */
  line: string;
  /** Suggested follow-up only when the stored follow-up date is due or the wait is late. Owner confirms. */
  followUp: FollowUpSuggestion | null;
  /** Learned route on a late wait, with a plain reason. Quiet when history is weak. */
  routeSuggestion: WaitRouteSuggestion | null;
  /** Learned or owner-set reply window on a late wait. Quiet when times are weak. */
  windowSuggestion: WaitWindowSuggestion | null;
  note: string | null;
  /** Plain note when real evidence was weak and the wait stays open. */
  evidenceNote: string | null;
};

export type WaitingClosedItem = {
  id: string;
  recorded: boolean;
  kind: WaitKind;
  sourceType: WaitSourceType | null;
  sourceId: string | null;
  title: string;
  waitingOn: string;
  closedAt: string;
  closedReason: WaitClosureReason;
  /** Who the wait was with, carried into per-person learning. */
  person: WaitPerson | null;
  /** Route that led to this real close, when stored evidence shows it. */
  route: WaitRoute | null;
  /** Opening date used to learn real wait durations. */
  sinceDate: string | null;
  reasonLine: string;
  whenLabel: string;
  /** Short line for the real next step this close unblocks, or null. */
  unblocked: string | null;
  /** One plain line for the screen and an agent. */
  line: string;
};

export type TaskWaitStatus = {
  open?: { id: string; waitingOn: string; title: string };
  closed?: { id: string; reasonLine: string; unblocked: string | null };
};

/**
 * Project open and closed waits onto the task they block, keyed by task id.
 * A task with an open wait is blocked; a closed wait carries the answer that
 * unblocked it.
 */
export function taskWaitStatusByTaskId(
  result: WaitingOnResult | null | undefined,
): Record<string, TaskWaitStatus> {
  const byTask: Record<string, TaskWaitStatus> = {};
  if (!result) return byTask;
  for (const item of result.items ?? []) {
    if (item.sourceType !== 'task' || !item.sourceId) continue;
    byTask[item.sourceId] = {
      ...byTask[item.sourceId],
      open: { id: item.id, waitingOn: item.waitingOn, title: item.title },
    };
  }
  for (const item of result.closed ?? []) {
    if (item.sourceType !== 'task' || !item.sourceId) continue;
    if (byTask[item.sourceId]?.open) continue;
    byTask[item.sourceId] = {
      ...byTask[item.sourceId],
      closed: { id: item.id, reasonLine: item.reasonLine, unblocked: item.unblocked },
    };
  }
  return byTask;
}

export type WaitingOnResult = {
  /** The single plain summary line for open waits. */
  line: string;
  items: WaitingItem[];
  /** Closed waits with the reason, time and real unblocked step. */
  closed: WaitingClosedItem[];
  /** True when the data holds no open wait. */
  empty: boolean;
  /** Date the reading used for relative wording, YYYY-MM-DD. */
  today: string;
  /** Learned, override or default normal time for each wait kind. */
  timing: WaitTiming[];
  /** Learned, override or kind-fallback time for each known person and kind. */
  personTiming: PersonWaitTiming[];
  /** Learned route that closed waits before, per kind. */
  routeTiming: WaitRouteTiming[];
  /** Learned, corrected or kind-fallback route for each known person and kind. */
  personRouteTiming: PersonRouteTiming[];
  /** Learned reply windows per kind. */
  windowTiming: WaitWindowTiming[];
  /** Learned, owner-set or kind-fallback reply windows per person and kind. */
  personWindowTiming: PersonWindowTiming[];
  /** One quiet window suggestion for a new ask that is ready to go out, else null. */
  askSuggestion: AskWindowSuggestion | null;
  /** The reconciled evidence snapshot this read used (next step, offers, replies). */
  evidence?: WaitingEvidence;
};

export type WaitOwner = {
  id?: string | null;
  name?: string | null;
  email?: string | null;
};

export type BuildWaitingOnInput = {
  today: string;
  /** Workspace IANA time zone used for local closed dates. Defaults to Pacific/Auckland. */
  timeZone?: string;
  /** Optional current UTC instant, used to skip today's window if it has passed. */
  now?: string;
  /** The signed-in owner, so a wait about the owner is never shown as open. */
  owner?: WaitOwner | null;
  records?: WaitingRecord[];
  offers?: InferredOffer[];
  assignments?: InferredAssignment[];
  evidence?: WaitingEvidence;
  timing?: WaitTimingInput;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function parseIsoParts(iso: string): { y: number; m: number; d: number } | null {
  if (!ISO_DATE.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return { y, m, d };
}

/** Whole calendar days from `fromIso` to `toIso`. Date-only, no DST drift. */
export function calendarDaysBetween(fromIso: string, toIso: string): number | null {
  const from = parseIsoParts(fromIso);
  const to = parseIsoParts(toIso);
  if (!from || !to) return null;
  return Math.round((Date.UTC(to.y, to.m - 1, to.d) - Date.UTC(from.y, from.m - 1, from.d)) / 86400000);
}

const NZ_TIME_ZONE = 'Pacific/Auckland';

/** Convert a stored instant to a workspace-local YYYY-MM-DD date. */
function localDateForInstant(value: string, timeZone?: string): string | null {
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) return null;
  if (!timeZone) return value.slice(0, 10);
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(instant);
    const fields = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
    if (!fields.year || !fields.month || !fields.day) return null;
    return `${fields.year}-${fields.month}-${fields.day}`;
  } catch {
    return null;
  }
}

type NzClockParts = {
  date: string;
  weekday: number;
  minute: number;
};

/** Convert a stored instant to NZ local date, weekday and minute of day. */
function nzClockParts(iso: string): NzClockParts | null {
  const instant = new Date(iso);
  if (Number.isNaN(instant.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: NZ_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const fields = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  const year = Number(fields.year);
  const month = Number(fields.month);
  const day = Number(fields.day);
  const hour = Number(fields.hour);
  const minute = Number(fields.minute);
  if (![year, month, day, hour, minute].every(Number.isFinite)) return null;
  const date = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return { date, weekday, minute: hour * 60 + minute };
}

function addCalendarDays(iso: string, days: number): string | null {
  const parts = parseIsoParts(iso);
  if (!parts) return null;
  const date = new Date(Date.UTC(parts.y, parts.m - 1, parts.d + days));
  return date.toISOString().slice(0, 10);
}

function weekdayOfIso(iso: string): number | null {
  const parts = parseIsoParts(iso);
  if (!parts) return null;
  return new Date(Date.UTC(parts.y, parts.m - 1, parts.d)).getUTCDay();
}

function waitDayCount(days: number): string {
  if (days === 0) return 'less than a day';
  return days === 1 ? '1 day' : `${days} days`;
}

function medianDays(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  const value = sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
  return Math.max(0, Math.round(value));
}

function slowerTypicalDay(sorted: number[]): number {
  // Nearest-rank upper quartile: the slower typical wait, not the slowest.
  const index = Math.max(0, Math.ceil(0.75 * sorted.length) - 1);
  return sorted[index] ?? 0;
}

/** Recent waits count more, but old waits fade slowly and still count. */
const RECENCY_HALF_LIFE_DAYS = 90;
/** How far back a wait counts as recent history. */
const RECENT_WINDOW_DAYS = 180;
/** At least this many recent waits are needed before a trend can move the line. */
const MIN_RECENT_SAMPLES = 3;

type RecentSummary = {
  recentNormalDays: number;
  recentSampleCount: number;
  trend: WaitTimingTrend;
};

type SampleSummary = {
  sampleCount: number;
  rangeMinDays: number | null;
  rangeMaxDays: number | null;
  wideVariation: boolean;
  overallNormalDays: number | null;
  recentNormalDays: number | null;
  recentSampleCount: number;
  trend: WaitTimingTrend;
};

function weightedMedianDays(entries: Array<{ days: number; weight: number }>): number {
  const sorted = [...entries].sort((a, b) => a.days - b.days);
  const total = sorted.reduce((sum, entry) => sum + entry.weight, 0);
  if (sorted.length === 0) return 0;
  if (total <= 0) return medianDays(sorted.map((entry) => entry.days));
  const half = total / 2;
  let running = 0;
  for (const entry of sorted) {
    running += entry.weight;
    if (running >= half) return Math.max(0, Math.round(entry.days));
  }
  return Math.max(0, Math.round(sorted[sorted.length - 1].days));
}

function summarizeSamples(samples: WaitDurationSample[], today?: string): SampleSummary {
  const valid = samples
    .filter((sample) => Number.isFinite(sample.days) && sample.days >= 0)
    .map((sample) => ({ ...sample, days: Math.max(0, Math.round(sample.days)) }));
  const durations = valid.map((sample) => sample.days).sort((a, b) => a - b);
  const sampleCount = durations.length;
  const rangeMinDays = sampleCount > 0 ? durations[0] : null;
  const rangeMaxDays = sampleCount > 0 ? durations[sampleCount - 1] : null;
  const median = sampleCount > 0 ? medianDays(durations) : null;
  // A single odd very late wait on a short list must not swing the norm.
  const wideVariation = sampleCount >= 4
    && rangeMinDays != null
    && rangeMaxDays != null
    && median != null
    && (rangeMaxDays - rangeMinDays) >= Math.max(2, Math.ceil(median * 1.5));
  const overallNormalDays = median == null
    ? null
    : wideVariation
      ? slowerTypicalDay(durations)
      : median;
  if (sampleCount === 0 || overallNormalDays == null) {
    return {
      sampleCount,
      rangeMinDays,
      rangeMaxDays,
      wideVariation,
      overallNormalDays,
      recentNormalDays: null,
      recentSampleCount: 0,
      trend: 'steady',
    };
  }

  if (!today || !valid.some((sample) => typeof sample.closedOn === 'string' && sample.closedOn)) {
    return {
      sampleCount,
      rangeMinDays,
      rangeMaxDays,
      wideVariation,
      overallNormalDays,
      recentNormalDays: overallNormalDays,
      recentSampleCount: 0,
      trend: 'steady',
    };
  }

  const withAge = valid.map((sample) => {
    const age = typeof sample.closedOn === 'string' && sample.closedOn
      ? calendarDaysBetween(sample.closedOn, today)
      : null;
    const weight = age == null ? 1 : age < 0 ? 0 : 0.5 ** (age / RECENCY_HALF_LIFE_DAYS);
    const recent = age != null && age >= 0 && age <= RECENT_WINDOW_DAYS;
    return { ...sample, age, weight, recent };
  });
  const recentNormalDays = weightedMedianDays(withAge.map((sample) => ({ days: sample.days, weight: sample.weight })));
  const recent = withAge.filter((sample) => sample.recent);
  const recentSampleCount = recent.length;

  let trend: WaitTimingTrend = 'steady';
  const threshold = Math.max(2, Math.ceil(overallNormalDays * 0.25));
  const difference = recentNormalDays - overallNormalDays;
  if (recentSampleCount >= MIN_RECENT_SAMPLES && Math.abs(difference) >= threshold) {
    const need = Math.ceil(recent.length * 2 / 3);
    const faster = recent.filter((sample) => sample.days < overallNormalDays).length;
    const slower = recent.filter((sample) => sample.days > overallNormalDays).length;
    if (difference < 0 && faster >= need) trend = 'faster';
    else if (difference > 0 && slower >= need) trend = 'slower';
  }

  return {
    sampleCount,
    rangeMinDays,
    rangeMaxDays,
    wideVariation,
    overallNormalDays,
    recentNormalDays,
    recentSampleCount,
    trend,
  };
}

/**
 * Learn a normal wait time per kind from real opened-to-closed durations.
 * Recent waits count more, but the effective normal moves only when recent
 * waits clearly agree. Owner overrides win. With no history, a labelled
 * default is returned and stays quiet: no time limit is invented.
 */
export function learnWaitTiming(input: WaitTimingInput = {}): WaitTiming[] {
  const history = input.history ?? [];
  return WAIT_KINDS.map((kind) => {
    const samples = history.filter((sample) => sample.kind === kind);
    const summary = summarizeSamples(samples, input.today);
    const recentSampleCount = summary.recentSampleCount;
    const overallNormalDays = summary.overallNormalDays;
    const recentNormalDays = summary.recentNormalDays;
    const override = input.overrides?.[kind];
    if (typeof override === 'number' && Number.isFinite(override) && override >= 1) {
      const overrideDays = Math.round(override);
      return {
        kind,
        label: WAIT_KIND_LABELS[kind],
        normalDays: overrideDays,
        source: 'override',
        sampleCount: summary.sampleCount,
        rangeMinDays: summary.rangeMinDays,
        rangeMaxDays: summary.rangeMaxDays,
        wideVariation: summary.wideVariation,
        overallNormalDays: overrideDays,
        recentNormalDays: overrideDays,
        recentSampleCount,
        trend: 'steady',
        recentUsed: false,
      };
    }
    if (overallNormalDays == null || recentNormalDays == null) {
      const defaultDays = DEFAULT_WAIT_DAYS[kind];
      return {
        kind,
        label: WAIT_KIND_LABELS[kind],
        normalDays: defaultDays,
        source: 'default',
        sampleCount: 0,
        rangeMinDays: null,
        rangeMaxDays: null,
        wideVariation: false,
        overallNormalDays: defaultDays,
        recentNormalDays: defaultDays,
        recentSampleCount: 0,
        trend: 'steady',
        recentUsed: false,
      };
    }
    const recentUsed = summary.trend !== 'steady';
    return {
      kind,
      label: WAIT_KIND_LABELS[kind],
      normalDays: recentUsed ? recentNormalDays : overallNormalDays,
      source: 'learned',
      sampleCount: summary.sampleCount,
      rangeMinDays: summary.rangeMinDays,
      rangeMaxDays: summary.rangeMaxDays,
      wideVariation: summary.wideVariation,
      overallNormalDays,
      recentNormalDays,
      recentSampleCount,
      trend: summary.trend,
      recentUsed,
    };
  });
}

/**
 * Learn a normal time for each person and wait kind. A person's own history is
 * used only after 3 closed waits. It is blended with the kind time so one odd
 * wait cannot swing it. Recent history can move the normal only when at least
 * 3 recent waits clearly agree. Owner overrides win; otherwise fall back to the
 * kind.
 */
export function learnPersonWaitTiming(input: {
  history?: WaitDurationSample[];
  overrides?: WaitPersonOverride[];
  kindTiming?: WaitTiming[];
  people?: WaitPersonRef[];
  today?: string;
} = {}): PersonWaitTiming[] {
  const history = input.history ?? [];
  const kindTiming = input.kindTiming ?? learnWaitTiming({ history, today: input.today });
  const kindByKind = new Map(kindTiming.map((item) => [item.kind, item]));
  const names = new Map<string, string>();
  const pairs = new Map<string, { key: string; kind: WaitKind }>();

  const addPerson = (key: string | null | undefined, name: string | null | undefined, kind: WaitKind) => {
    const cleanKey = typeof key === 'string' ? key.trim() : '';
    if (!cleanKey || !WAIT_KINDS.includes(kind)) return;
    if (typeof name === 'string' && name.trim()) names.set(cleanKey, name.trim());
    pairs.set(`${cleanKey}|${kind}`, { key: cleanKey, kind });
  };

  for (const sample of history) addPerson(sample.personKey, sample.personName, sample.kind);
  for (const person of input.people ?? []) addPerson(person.key, person.name, person.kind);
  for (const override of input.overrides ?? []) addPerson(override.key, override.name, override.kind);

  return [...pairs.values()]
    .map(({ key, kind }) => {
      const kindInfo = kindByKind.get(kind)
        ?? learnWaitTiming({ history, today: input.today }).find((item) => item.kind === kind)!;
      const samples = history.filter((sample) => sample.personKey === key && sample.kind === kind);
      const summary = summarizeSamples(samples, input.today);
      const sampleCount = summary.sampleCount;
      const rangeMinDays = summary.rangeMinDays;
      const rangeMaxDays = summary.rangeMaxDays;
      const wideVariation = summary.wideVariation;
      const overallOwn = summary.overallNormalDays;
      const recentOwn = summary.recentNormalDays;
      const ownTrend = summary.trend;
      const learnedDays = sampleCount >= 3 ? overallOwn : null;
      const override = (input.overrides ?? []).find((item) => item.key === key && item.kind === kind
        && Number.isFinite(item.normalDays) && item.normalDays >= 1);
      const name = names.get(key) ?? 'Person';

      if (override) {
        const overrideDays = Math.round(override.normalDays);
        return {
          key,
          name,
          kind,
          kindLabel: WAIT_KIND_LABELS[kind],
          normalDays: overrideDays,
          source: 'override' as const,
          sampleCount,
          rangeMinDays,
          rangeMaxDays,
          wideVariation,
          learnedDays,
          overrideDays,
          kindNormalDays: kindInfo.normalDays,
          kindSource: kindInfo.source,
          overallNormalDays: overrideDays,
          recentNormalDays: overrideDays,
          recentSampleCount: summary.recentSampleCount,
          trend: 'steady' as const,
          recentUsed: false,
        };
      }

      // An explicit kind setting is also the owner's setting, so it wins over
      // personal history. Otherwise a person with enough history blends with
      // the learned kind time; a default is never blended or used to call late.
      if (kindInfo.source === 'override') {
        return {
          key,
          name,
          kind,
          kindLabel: WAIT_KIND_LABELS[kind],
          normalDays: kindInfo.normalDays,
          source: 'kind' as const,
          sampleCount,
          rangeMinDays,
          rangeMaxDays,
          wideVariation,
          learnedDays,
          overrideDays: null,
          kindNormalDays: kindInfo.normalDays,
          kindSource: kindInfo.source,
          overallNormalDays: kindInfo.overallNormalDays,
          recentNormalDays: kindInfo.recentNormalDays,
          recentSampleCount: kindInfo.recentSampleCount,
          trend: kindInfo.trend,
          recentUsed: false,
        };
      }

      if (sampleCount >= 3 && overallOwn != null && recentOwn != null) {
        const weight = Math.min(0.85, sampleCount / (sampleCount + 1));
        const blend = (ownDays: number, kindDays: number) => kindInfo.source === 'learned'
          ? Math.max(0, Math.round(ownDays * weight + kindDays * (1 - weight)))
          : ownDays;
        const ownEffective = ownTrend !== 'steady' ? recentOwn : overallOwn;
        const blended = blend(ownEffective, kindInfo.normalDays);
        const overallNormalDays = blend(overallOwn, kindInfo.overallNormalDays);
        const recentNormalDays = blend(recentOwn, kindInfo.recentNormalDays);
        const trend = ownTrend !== 'steady'
          ? ownTrend
          : kindInfo.source === 'learned' && kindInfo.recentUsed
            ? kindInfo.trend
            : 'steady';
        const recentUsed = ownTrend !== 'steady' || (kindInfo.source === 'learned' && kindInfo.recentUsed);
        return {
          key,
          name,
          kind,
          kindLabel: WAIT_KIND_LABELS[kind],
          normalDays: blended,
          source: 'learned' as const,
          sampleCount,
          rangeMinDays,
          rangeMaxDays,
          wideVariation,
          learnedDays,
          overrideDays: null,
          kindNormalDays: kindInfo.normalDays,
          kindSource: kindInfo.source,
          overallNormalDays,
          recentNormalDays,
          recentSampleCount: summary.recentSampleCount,
          trend,
          recentUsed,
        };
      }

      return {
        key,
        name,
        kind,
        kindLabel: WAIT_KIND_LABELS[kind],
        normalDays: kindInfo.normalDays,
        source: 'kind' as const,
        sampleCount,
        rangeMinDays,
        rangeMaxDays,
        wideVariation,
        learnedDays: null,
        overrideDays: null,
        kindNormalDays: kindInfo.normalDays,
        kindSource: kindInfo.source,
        overallNormalDays: kindInfo.overallNormalDays,
        recentNormalDays: kindInfo.recentNormalDays,
        recentSampleCount: kindInfo.recentSampleCount,
        trend: kindInfo.trend,
        recentUsed: kindInfo.recentUsed,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name) || WAIT_KINDS.indexOf(a.kind) - WAIT_KINDS.indexOf(b.kind));
}

const ROUTE_RECENT_WINDOW_DAYS = 180;
const MIN_ROUTE_SAMPLES = 2;

type RouteSummary = {
  route: WaitRoute | null;
  sampleCount: number;
  routeCounts: Partial<Record<WaitRoute, number>>;
  recentSampleCount: number;
};

function addRouteCount(counts: Partial<Record<WaitRoute, number>>, route: WaitRoute): void {
  counts[route] = (counts[route] ?? 0) + 1;
}

function pickRouteWinner(counts: Partial<Record<WaitRoute, number>>, total: number): WaitRoute | null {
  if (total < MIN_ROUTE_SAMPLES) return null;
  let best: WaitRoute | null = null;
  let bestCount = 0;
  for (const route of WAIT_ROUTES) {
    const count = counts[route] ?? 0;
    if (count > bestCount) {
      best = route;
      bestCount = count;
    }
  }
  if (!best || bestCount < MIN_ROUTE_SAMPLES || bestCount * 2 <= total) return null;
  return best;
}

function summarizeRouteSamples(samples: WaitRouteSample[], today?: string): RouteSummary {
  const valid = samples.filter((sample) => WAIT_KINDS.includes(sample.kind) && WAIT_ROUTES.includes(sample.route));
  const routeCounts: Partial<Record<WaitRoute, number>> = {};
  for (const sample of valid) addRouteCount(routeCounts, sample.route);
  const overallWinner = pickRouteWinner(routeCounts, valid.length);

  const recentValid = valid.filter((sample) => {
    if (!today || typeof sample.closedOn !== 'string' || !sample.closedOn) return false;
    const age = calendarDaysBetween(sample.closedOn, today);
    return age != null && age >= 0 && age <= ROUTE_RECENT_WINDOW_DAYS;
  });
  let route: WaitRoute | null = overallWinner;
  if (recentValid.length >= MIN_ROUTE_SAMPLES) {
    const recentCounts: Partial<Record<WaitRoute, number>> = {};
    for (const sample of recentValid) addRouteCount(recentCounts, sample.route);
    const recentWinner = pickRouteWinner(recentCounts, recentValid.length);
    if (recentWinner) route = recentWinner;
  }
  return {
    route,
    sampleCount: valid.length,
    routeCounts,
    recentSampleCount: recentValid.length,
  };
}

/** Learn the route that closes waits before, per kind, from real closes only. */
export function learnWaitRouteTiming(input: {
  history?: WaitRouteSample[];
  today?: string;
} = {}): WaitRouteTiming[] {
  const history = input.history ?? [];
  return WAIT_KINDS.map((kind) => {
    const summary = summarizeRouteSamples(history.filter((sample) => sample.kind === kind), input.today);
    return {
      kind,
      label: WAIT_KIND_LABELS[kind],
      route: summary.route,
      source: summary.route ? 'learned' as const : 'none' as const,
      sampleCount: summary.sampleCount,
      routeCounts: summary.routeCounts,
      recentSampleCount: summary.recentSampleCount,
    };
  });
}

/** Learn the route that worked before for each person and kind. */
export function learnPersonRouteTiming(input: {
  history?: WaitRouteSample[];
  overrides?: WaitRouteOverride[];
  kindTiming?: WaitRouteTiming[];
  people?: WaitPersonRef[];
  today?: string;
} = {}): PersonRouteTiming[] {
  const history = input.history ?? [];
  const kindTiming = input.kindTiming ?? learnWaitRouteTiming({ history, today: input.today });
  const kindByKind = new Map(kindTiming.map((item) => [item.kind, item]));
  const names = new Map<string, string>();
  const pairs = new Map<string, { key: string; kind: WaitKind }>();

  const addPerson = (key: string | null | undefined, name: string | null | undefined, kind: WaitKind) => {
    const cleanKey = typeof key === 'string' ? key.trim() : '';
    if (!cleanKey || !WAIT_KINDS.includes(kind)) return;
    if (typeof name === 'string' && name.trim()) names.set(cleanKey, name.trim());
    pairs.set(`${cleanKey}|${kind}`, { key: cleanKey, kind });
  };

  for (const sample of history) addPerson(sample.personKey, sample.personName, sample.kind);
  for (const person of input.people ?? []) addPerson(person.key, person.name, person.kind);
  for (const override of input.overrides ?? []) addPerson(override.key, override.name, override.kind);

  return [...pairs.values()]
    .map(({ key, kind }) => {
      const kindInfo = kindByKind.get(kind)
        ?? learnWaitRouteTiming({ history, today: input.today }).find((item) => item.kind === kind)!;
      const summary = summarizeRouteSamples(
        history.filter((sample) => sample.personKey === key && sample.kind === kind),
        input.today,
      );
      const override = (input.overrides ?? []).find((item) => item.key === key && item.kind === kind
        && WAIT_ROUTES.includes(item.route));
      const name = names.get(key) ?? 'Person';
      const kindRoute = kindInfo.route;
      const kindSource: 'learned' | 'none' = kindInfo.source;
      if (override) {
        return {
          key,
          name,
          kind,
          kindLabel: WAIT_KIND_LABELS[kind],
          route: override.route,
          source: 'override' as const,
          sampleCount: summary.sampleCount,
          routeCounts: summary.routeCounts,
          recentSampleCount: summary.recentSampleCount,
          kindRoute,
          kindSource,
          overrideRoute: override.route,
        };
      }
      if (summary.route) {
        return {
          key,
          name,
          kind,
          kindLabel: WAIT_KIND_LABELS[kind],
          route: summary.route,
          source: 'learned' as const,
          sampleCount: summary.sampleCount,
          routeCounts: summary.routeCounts,
          recentSampleCount: summary.recentSampleCount,
          kindRoute,
          kindSource,
          overrideRoute: null,
        };
      }
      return {
        key,
        name,
        kind,
        kindLabel: WAIT_KIND_LABELS[kind],
        route: kindRoute,
        source: kindRoute ? 'kind' as const : 'none' as const,
        sampleCount: summary.sampleCount,
        routeCounts: summary.routeCounts,
        recentSampleCount: summary.recentSampleCount,
        kindRoute,
        kindSource,
        overrideRoute: null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name) || WAIT_KINDS.indexOf(a.kind) - WAIT_KINDS.indexOf(b.kind));
}

type ResolvedWaitRoute = {
  route: WaitRoute;
  basis: 'person_override' | 'person_learned' | 'kind_learned';
  sampleCount: number;
  personName: string | null;
};

function resolveWaitRoute(
  kind: WaitKind,
  person: WaitPerson | null,
  routeTiming: WaitRouteTiming[],
  personRouteTiming: PersonRouteTiming[],
): ResolvedWaitRoute | null {
  const entry = person ? personRouteTiming.find((item) => item.key === person.key && item.kind === kind) : undefined;
  const kindInfo = routeTiming.find((item) => item.kind === kind);
  if (entry && entry.route) {
    if (entry.source === 'override') {
      return { route: entry.route, basis: 'person_override', sampleCount: entry.sampleCount, personName: entry.name };
    }
    if (entry.source === 'learned') {
      return { route: entry.route, basis: 'person_learned', sampleCount: entry.sampleCount, personName: entry.name };
    }
    if (entry.source === 'kind' && kindInfo?.source === 'learned') {
      return { route: entry.route, basis: 'kind_learned', sampleCount: kindInfo.sampleCount, personName: null };
    }
  }
  if (kindInfo?.source === 'learned' && kindInfo.route) {
    return { route: kindInfo.route, basis: 'kind_learned', sampleCount: kindInfo.sampleCount, personName: null };
  }
  return null;
}

function routeReason(route: WaitRoute, basis: ResolvedWaitRoute['basis'], personName: string | null): string {
  const who = personName?.trim() || null;
  if (basis === 'kind_learned' || !who) {
    if (route === 'email') return 'Email closes most waits like this.';
    if (route === 'task') return 'A team task or message closes most waits like this.';
    if (route === 'call') return 'A phone call closes most waits like this.';
    return 'A meeting closes most waits like this.';
  }
  if (route === 'email') return `${who} answers email, not tasks.`;
  if (route === 'task') return `${who} answers tasks, not email.`;
  if (route === 'call') return `${who} answers phone calls.`;
  return `${who} answers meetings.`;
}

const WINDOW_RANGES: Record<WaitWindowSlot, { start: number; end: number }> = {
  morning: { start: 7 * 60, end: 12 * 60 },
  afternoon: { start: 12 * 60, end: 17 * 60 },
  evening: { start: 17 * 60, end: 20 * 60 },
  night: { start: 20 * 60, end: 7 * 60 },
};
const MIN_WINDOW_SAMPLES = 3;

type WindowSummary = {
  slot: WaitWindowSlot | null;
  weekday: number | null;
  weekdaysOnly: boolean;
  sampleCount: number;
  slotCounts: Partial<Record<WaitWindowSlot, number>>;
};

function daytimeSlotForMinute(minute: number): WaitWindowSlot | null {
  if (minute >= WINDOW_RANGES.morning.start && minute < WINDOW_RANGES.morning.end) return 'morning';
  if (minute >= WINDOW_RANGES.afternoon.start && minute < WINDOW_RANGES.afternoon.end) return 'afternoon';
  if (minute >= WINDOW_RANGES.evening.start && minute < WINDOW_RANGES.evening.end) return 'evening';
  return null;
}

function summarizeWindowSamples(samples: WaitWindowSample[]): WindowSummary {
  const valid = samples.filter((sample) => WAIT_KINDS.includes(sample.kind)
    && Number.isInteger(sample.weekday) && sample.weekday >= 0 && sample.weekday <= 6
    && Number.isFinite(sample.minute) && sample.minute >= 0 && sample.minute < 1440);
  const slotCounts: Partial<Record<WaitWindowSlot, number>> = {};
  const eligible = valid.filter((sample) => {
    const slot = daytimeSlotForMinute(sample.minute);
    if (!slot) return false;
    slotCounts[slot] = (slotCounts[slot] ?? 0) + 1;
    return true;
  });
  if (eligible.length < MIN_WINDOW_SAMPLES) {
    return { slot: null, weekday: null, weekdaysOnly: false, sampleCount: valid.length, slotCounts };
  }
  let bestSlot: WaitWindowSlot | null = null;
  let bestCount = 0;
  for (const slot of ['morning', 'afternoon', 'evening'] as WaitWindowSlot[]) {
    const count = slotCounts[slot] ?? 0;
    if (count > bestCount) {
      bestSlot = slot;
      bestCount = count;
    }
  }
  if (!bestSlot || bestCount < MIN_WINDOW_SAMPLES || bestCount * 3 < eligible.length * 2) {
    return { slot: null, weekday: null, weekdaysOnly: false, sampleCount: valid.length, slotCounts };
  }

  const slotSamples = eligible.filter((sample) => daytimeSlotForMinute(sample.minute) === bestSlot);
  const weekdayCounts = new Map<number, number>();
  for (const sample of slotSamples) {
    weekdayCounts.set(sample.weekday, (weekdayCounts.get(sample.weekday) ?? 0) + 1);
  }
  let bestWeekday: number | null = null;
  let bestWeekdayCount = 0;
  for (const [weekday, count] of weekdayCounts) {
    if (count > bestWeekdayCount) {
      bestWeekday = weekday;
      bestWeekdayCount = count;
    }
  }
  const weekday = bestWeekday != null && bestWeekdayCount >= MIN_WINDOW_SAMPLES
    && bestWeekdayCount * 3 >= slotSamples.length * 2
    ? bestWeekday
    : null;
  const weekdaysOnly = !eligible.some((sample) => sample.weekday === 0 || sample.weekday === 6);
  return { slot: bestSlot, weekday, weekdaysOnly, sampleCount: valid.length, slotCounts };
}

/** Learn when replies usually arrive, per kind, from real NZ close times. */
export function learnWaitWindowTiming(input: {
  history?: WaitWindowSample[];
} = {}): WaitWindowTiming[] {
  const history = input.history ?? [];
  return WAIT_KINDS.map((kind) => {
    const summary = summarizeWindowSamples(history.filter((sample) => sample.kind === kind));
    return {
      kind,
      label: WAIT_KIND_LABELS[kind],
      slot: summary.slot,
      weekday: summary.weekday,
      weekdaysOnly: summary.weekdaysOnly,
      source: summary.slot ? 'learned' as const : 'none' as const,
      sampleCount: summary.sampleCount,
      slotCounts: summary.slotCounts,
    };
  });
}

/** Learn the reply window for each person and kind, with owner overrides first. */
export function learnPersonWindowTiming(input: {
  history?: WaitWindowSample[];
  overrides?: WaitWindowOverride[];
  kindTiming?: WaitWindowTiming[];
  people?: WaitPersonRef[];
} = {}): PersonWindowTiming[] {
  const history = input.history ?? [];
  const kindTiming = input.kindTiming ?? learnWaitWindowTiming({ history });
  const kindByKind = new Map(kindTiming.map((item) => [item.kind, item]));
  const names = new Map<string, string>();
  const pairs = new Map<string, { key: string; kind: WaitKind }>();

  const addPerson = (key: string | null | undefined, name: string | null | undefined, kind: WaitKind) => {
    const cleanKey = typeof key === 'string' ? key.trim() : '';
    if (!cleanKey || !WAIT_KINDS.includes(kind)) return;
    if (typeof name === 'string' && name.trim()) names.set(cleanKey, name.trim());
    pairs.set(`${cleanKey}|${kind}`, { key: cleanKey, kind });
  };

  for (const sample of history) addPerson(sample.personKey, sample.personName, sample.kind);
  for (const person of input.people ?? []) addPerson(person.key, person.name, person.kind);
  for (const override of input.overrides ?? []) addPerson(override.key, override.name, override.kind);

  return [...pairs.values()]
    .map(({ key, kind }) => {
      const kindInfo = kindByKind.get(kind)
        ?? learnWaitWindowTiming({ history }).find((item) => item.kind === kind)!;
      const summary = summarizeWindowSamples(history.filter((sample) => sample.personKey === key && sample.kind === kind));
      const override = (input.overrides ?? []).find((item) => item.key === key && item.kind === kind
        && WAIT_WINDOW_SLOTS.includes(item.slot)
        && (item.weekday == null || (Number.isInteger(item.weekday) && item.weekday >= 0 && item.weekday <= 6)));
      const name = names.get(key) ?? 'Person';
      const base = {
        key,
        name,
        kind,
        kindLabel: WAIT_KIND_LABELS[kind],
        sampleCount: summary.sampleCount,
        kindSlot: kindInfo.slot,
        kindWeekday: kindInfo.weekday,
        kindWeekdaysOnly: kindInfo.weekdaysOnly,
        kindSource: kindInfo.source,
      };
      if (override) {
        return {
          ...base,
          slot: override.slot,
          weekday: override.weekday,
          weekdaysOnly: false,
          source: 'override' as const,
          overrideWeekday: override.weekday,
          overrideSlot: override.slot,
        };
      }
      if (summary.slot) {
        return {
          ...base,
          slot: summary.slot,
          weekday: summary.weekday,
          weekdaysOnly: summary.weekdaysOnly,
          source: 'learned' as const,
          overrideWeekday: null,
          overrideSlot: null,
        };
      }
      return {
        ...base,
        slot: kindInfo.slot,
        weekday: kindInfo.weekday,
        weekdaysOnly: kindInfo.weekdaysOnly,
        source: kindInfo.slot ? 'kind' as const : 'none' as const,
        overrideWeekday: null,
        overrideSlot: null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name) || WAIT_KINDS.indexOf(a.kind) - WAIT_KINDS.indexOf(b.kind));
}

type ResolvedWaitWindow = {
  slot: WaitWindowSlot;
  weekday: number | null;
  weekdaysOnly: boolean;
  basis: 'person_override' | 'person_learned' | 'kind_learned';
  sampleCount: number;
};

function resolveWaitWindow(
  kind: WaitKind,
  person: WaitPerson | null,
  windowTiming: WaitWindowTiming[],
  personWindowTiming: PersonWindowTiming[],
): ResolvedWaitWindow | null {
  const entry = person ? personWindowTiming.find((item) => item.key === person.key && item.kind === kind) : undefined;
  const kindInfo = windowTiming.find((item) => item.kind === kind);
  if (entry && entry.slot) {
    if (entry.source === 'override') {
      return {
        slot: entry.slot,
        weekday: entry.weekday,
        weekdaysOnly: entry.weekdaysOnly,
        basis: 'person_override',
        sampleCount: entry.sampleCount,
      };
    }
    if (entry.source === 'learned') {
      return {
        slot: entry.slot,
        weekday: entry.weekday,
        weekdaysOnly: entry.weekdaysOnly,
        basis: 'person_learned',
        sampleCount: entry.sampleCount,
      };
    }
    if (entry.source === 'kind' && kindInfo?.source === 'learned') {
      return {
        slot: entry.slot,
        weekday: entry.weekday,
        weekdaysOnly: entry.weekdaysOnly,
        basis: 'kind_learned',
        sampleCount: kindInfo.sampleCount,
      };
    }
  }
  if (kindInfo?.source === 'learned' && kindInfo.slot) {
    return {
      slot: kindInfo.slot,
      weekday: kindInfo.weekday,
      weekdaysOnly: kindInfo.weekdaysOnly,
      basis: 'kind_learned',
      sampleCount: kindInfo.sampleCount,
    };
  }
  return null;
}

function nextReplyWindow(
  today: string,
  currentMinute: number,
  window: ResolvedWaitWindow,
): { date: string; weekday: number; startMinute: number; endMinute: number } | null {
  const range = WINDOW_RANGES[window.slot];
  for (let offset = 0; offset <= 21; offset += 1) {
    const date = addCalendarDays(today, offset);
    if (!date) continue;
    const weekday = weekdayOfIso(date);
    if (weekday == null) continue;
    if (window.weekday != null && weekday !== window.weekday) continue;
    if (window.weekday == null && window.weekdaysOnly && (weekday === 0 || weekday === 6)) continue;
    // A window that already started today is not suggested again.
    if (offset === 0 && currentMinute >= range.start) continue;
    return { date, weekday, startMinute: range.start, endMinute: range.end };
  }
  return null;
}

type ResolvedWaitTiming = {
  normalDays: number;
  basis: WaitingItem['timingBasis'];
  lateAllowed: boolean;
};

function resolveWaitTiming(
  kind: WaitKind,
  person: WaitPerson | null,
  kindTiming: WaitTiming,
  personTiming: PersonWaitTiming[],
): ResolvedWaitTiming {
  const personEntry = person
    ? personTiming.find((item) => item.key === person.key && item.kind === kind)
    : undefined;
  if (personEntry) {
    if (personEntry.source === 'override') {
      return { normalDays: personEntry.normalDays, basis: 'person_override', lateAllowed: true };
    }
    if (personEntry.source === 'learned') {
      return { normalDays: personEntry.normalDays, basis: 'person_learned', lateAllowed: true };
    }
    if (personEntry.kindSource === 'override') {
      return { normalDays: personEntry.normalDays, basis: 'kind_override', lateAllowed: true };
    }
    if (personEntry.kindSource === 'learned') {
      return { normalDays: personEntry.normalDays, basis: 'kind_learned', lateAllowed: true };
    }
    return { normalDays: personEntry.normalDays, basis: 'default', lateAllowed: false };
  }
  if (kindTiming.source === 'override') {
    return { normalDays: kindTiming.normalDays, basis: 'kind_override', lateAllowed: true };
  }
  if (kindTiming.source === 'learned') {
    return { normalDays: kindTiming.normalDays, basis: 'kind_learned', lateAllowed: true };
  }
  return { normalDays: kindTiming.normalDays, basis: 'default', lateAllowed: false };
}

export type ParsedWaitDate = {
  date: string | null;
  /** none = no text was given; no_date = text had no clear date; vague = only vague words. */
  status: 'ok' | 'none' | 'no_date' | 'vague';
  input: string | null;
};

/**
 * Resolve a date typed by the owner for a wait, using the shared NZ parser.
 * A clear date or clear past/future phrase resolves. Anything vague or
 * missing stays null: no date is invented.
 */
export function parseWaitDate(input: unknown, today: string): ParsedWaitDate {
  if (input == null) return { date: null, status: 'none', input: null };
  if (typeof input !== 'string') return { date: null, status: 'no_date', input: null };
  const text = input.trim();
  if (!text) return { date: null, status: 'none', input: '' };
  if (parseIsoParts(text)) return { date: text, status: 'ok', input: text };
  const mentions = findNzDateTimes(text, today);
  const dated = mentions.find((mention) => mention.date && mention.confidence !== 'low');
  if (dated?.date) return { date: dated.date, status: 'ok', input: text };
  const vague = mentions.some((mention) => mention.kind === 'vague' || mention.confidence === 'low');
  return { date: null, status: vague ? 'vague' : 'no_date', input: text };
}

function sincePhrase(sinceDate: string | null, today: string): string {
  if (!sinceDate) return 'with no date set';
  const days = calendarDaysBetween(sinceDate, today);
  if (days == null) return `since ${shortDateLabel(sinceDate)}`;
  if (days < 0) return `since ${shortDateLabel(sinceDate)}`;
  if (days === 0) return 'since today';
  if (days === 1) return 'since yesterday';
  if (days >= 14 && days % 7 === 0) return `since ${days / 7} weeks ago`;
  return `since ${days} days ago`;
}

function futureDatePhrase(dateIso: string, today: string): string {
  const days = calendarDaysBetween(today, dateIso);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  return shortDateLabel(dateIso);
}

function defaultFollowUpKind(kind: WaitKind): FollowUpKind {
  if (kind === 'email') return 'email';
  if (kind === 'other') return 'task';
  return 'message';
}

function buildFollowUp(kind: FollowUpKind, title: string, waitingOn: string): FollowUpSuggestion {
  const who = waitingOn.trim() || 'them';
  const what = title.trim() || 'this';
  if (kind === 'email') {
    return {
      kind: 'email',
      label: 'Email draft',
      subject: `Following up: ${what}`,
      body: `Hi ${who},\n\nJust following up on ${what}. Is there an update?\n\nThanks`,
      ownerConfirms: true,
    };
  }
  if (kind === 'task') {
    return {
      kind: 'task',
      label: 'Task suggestion',
      taskText: `Follow up with ${who} on ${what}`,
      ownerConfirms: true,
    };
  }
  return {
    kind: 'message',
    label: 'Message draft',
    text: `Hi ${who}, just following up on ${what}. Is there an update?`,
    ownerConfirms: true,
  };
}

function buildRouteFollowUp(route: WaitRoute, title: string, waitingOn: string): FollowUpSuggestion {
  const who = waitingOn.trim() || 'them';
  const what = title.trim() || 'this';
  if (route === 'email') return buildFollowUp('email', title, waitingOn);
  if (route === 'task') return buildFollowUp('task', title, waitingOn);
  if (route === 'call') {
    return {
      kind: 'call',
      label: 'Call suggestion',
      callText: `Call ${who} about ${what}.`,
      ownerConfirms: true,
    };
  }
  return {
    kind: 'meeting',
    label: 'Meeting suggestion',
    meetingText: `Ask ${who} for a short meeting about ${what}.`,
    ownerConfirms: true,
  };
}

function suggestedAction(suggestion: FollowUpSuggestion): string {
  if (suggestion.kind === 'email') return 'send a follow-up email';
  if (suggestion.kind === 'task') return 'add a follow-up task';
  if (suggestion.kind === 'call') return 'call them';
  if (suggestion.kind === 'meeting') return 'ask for a short meeting';
  return 'send a quiet message';
}

function buildItem(params: {
  id: string;
  recorded: boolean;
  kind: WaitKind;
  sourceType: WaitSourceType | null;
  sourceId: string | null;
  title: string;
  waitingOn: string;
  sinceDate: string | null;
  followUpOn: string | null;
  followUpKind: FollowUpKind | null;
  note: string | null;
  evidenceNote?: string | null;
  person: WaitPerson | null;
  timing: ResolvedWaitTiming;
  route: ResolvedWaitRoute | null;
  window: ResolvedWaitWindow | null;
  currentMinute: number;
  today: string;
}): WaitingItem {
  const { today } = params;
  const sinceLabel = sincePhrase(params.sinceDate, today);
  const title = params.title.trim() || 'Wait';
  const waitingOn = params.waitingOn.trim() || 'someone';
  const openDays = params.sinceDate ? calendarDaysBetween(params.sinceDate, today) : null;
  let followUpStatus: WaitingItem['followUpStatus'] = 'no_date';
  let nextStep = 'No follow-up date set.';
  let followUp: FollowUpSuggestion | null = null;
  let routeSuggestion: WaitRouteSuggestion | null = null;
  let windowSuggestion: WaitWindowSuggestion | null = null;
  let lateLine: string | null = null;

  if (params.followUpOn) {
    const daysUntil = calendarDaysBetween(today, params.followUpOn);
    if (daysUntil != null && daysUntil > 0) {
      followUpStatus = 'scheduled';
      nextStep = `Follow-up set for ${futureDatePhrase(params.followUpOn, today)}.`;
    } else if (daysUntil != null) {
      followUpStatus = 'due';
      const suggestion = buildFollowUp(
        params.followUpKind ?? defaultFollowUpKind(params.kind),
        title,
        waitingOn,
      );
      followUp = suggestion;
      nextStep = suggestion.kind === 'email'
        ? 'Follow up: send an email.'
        : suggestion.kind === 'task'
          ? 'Follow up: add a task.'
          : 'Follow up: send a message.';
    }
  } else if (
    params.timing.lateAllowed
    && openDays != null
    && openDays >= 0
    && openDays > params.timing.normalDays
  ) {
    // Use learned history or the owner's own setting only. A default never
    // calls a wait late, so no time limit is invented.
    const suggestion = params.route
      ? buildRouteFollowUp(params.route.route, title, params.person?.name?.trim() || waitingOn)
      : buildFollowUp(
        params.followUpKind ?? defaultFollowUpKind(params.kind),
        title,
        waitingOn,
      );
    followUpStatus = 'late';
    followUp = suggestion;
    const action = suggestedAction(suggestion);
    nextStep = `Suggested next step: ${action}.`;
    if (params.route) {
      routeSuggestion = {
        route: params.route.route,
        label: WAIT_ROUTE_LABELS[params.route.route],
        reason: routeReason(params.route.route, params.route.basis, params.route.personName),
        nextStep: `${action}.`,
        source: params.route.basis,
        sampleCount: params.route.sampleCount,
        ownerConfirms: true,
      };
    }
    const personName = params.person?.name?.trim() || null;
    if (params.window) {
      const next = nextReplyWindow(today, params.currentMinute, params.window);
      if (next) {
        const dayName = WAIT_WEEKDAY_NAMES[next.weekday];
        const label = `${dayName} ${WAIT_WINDOW_LABELS[params.window.slot]}`;
        const reason = params.window.basis === 'person_override'
          ? `Your chosen window is ${label}.`
          : `${label}, when ${personName ? `${personName} usually replies` : 'replies usually arrive'}.`;
        windowSuggestion = {
          weekday: next.weekday,
          slot: params.window.slot,
          label,
          reason,
          source: params.window.basis,
          sampleCount: params.window.sampleCount,
          ownerConfirms: true,
          startDate: next.date,
          startMinute: next.startMinute,
          endMinute: next.endMinute,
        };
      }
    }
    const withPerson = personName ? ` with ${personName}` : '';
    const normalPhrase = params.timing.basis === 'person_override' || params.timing.basis === 'person_learned'
      ? `Normal for ${personName ?? 'this person'} is ${waitDayCount(params.timing.normalDays)}.`
      : `Normal for this kind is ${waitDayCount(params.timing.normalDays)}.`;
    const routePhrase = routeSuggestion ? ` ${routeSuggestion.reason}` : '';
    const windowPhrase = windowSuggestion ? ` ${windowSuggestion.reason}` : '';
    lateLine = `Open ${waitDayCount(openDays)}${withPerson}. ${normalPhrase}${routePhrase}${windowPhrase} Suggested next step: ${action}.`;
  }

  const baseLine = lateLine
    ? `${title} — waiting on ${waitingOn} ${sinceLabel}. ${lateLine}`
    : `${title} — waiting on ${waitingOn} ${sinceLabel}. ${nextStep}`;
  const evidenceNote = params.evidenceNote?.trim() || null;
  return {
    id: params.id,
    recorded: params.recorded,
    kind: params.kind,
    sourceType: params.sourceType,
    sourceId: params.sourceId,
    title,
    waitingOn,
    person: params.person,
    timingBasis: params.timing.basis,
    normalDays: params.timing.normalDays,
    sinceDate: params.sinceDate,
    sinceLabel,
    followUpOn: params.followUpOn,
    followUpStatus,
    nextStep,
    openDays,
    late: Boolean(lateLine),
    lateLine,
    line: evidenceNote ? `${baseLine} ${evidenceNote}` : baseLine,
    followUp,
    routeSuggestion,
    windowSuggestion,
    note: params.note,
    evidenceNote,
  };
}

function reasonLine(reason: WaitClosureReason): string {
  switch (reason) {
    case 'reply_email': return 'closed by a reply email';
    case 'team_task_accepted': return 'closed when the team task was accepted';
    case 'team_task_declined': return 'closed when the team task was declined';
    case 'team_task_cancelled': return 'closed when the team task was cancelled';
    case 'team_task_completed': return 'closed when the team task was completed';
    case 'handover_completed': return 'closed when the handover was completed';
    case 'handover_cancelled': return 'closed when the handover was cancelled';
    case 'quote_accepted': return 'closed when the quote was accepted';
    case 'quote_declined': return 'closed when the quote was declined';
    case 'meeting_completed': return 'closed when the meeting covered the ask';
    case 'owner_closed': return 'closed by you';
  }
}

function closedWhenLabel(closedAt: string, today: string, timeZone?: string): string {
  const date = localDateForInstant(closedAt, timeZone) ?? closedAt.slice(0, 10);
  const days = calendarDaysBetween(date, today);
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  return `on ${shortDateLabel(date)}`;
}

function unblockedLine(jobId: string | null | undefined, evidence: WaitingEvidence | undefined): string | null {
  const jobNext = jobId ? evidence?.nextTaskByJob?.[jobId]?.trim() : null;
  if (jobNext) return `Next on this job: ${jobNext}.`;
  const todayNext = evidence?.nextOnToday?.trim();
  if (todayNext) return `Next step on Today: ${todayNext}.`;
  return null;
}

function routeFromClosureReason(reason: WaitClosureReason): WaitRoute | null {
  if (reason === 'reply_email') return 'email';
  if (reason === 'team_task_accepted' || reason === 'team_task_declined'
    || reason === 'team_task_cancelled' || reason === 'team_task_completed'
    || reason === 'handover_completed' || reason === 'handover_cancelled') return 'task';
  if (reason === 'meeting_completed') return 'meeting';
  return null;
}

function routeFromCallNote(note: string | null | undefined): WaitRoute | null {
  if (typeof note !== 'string' || !note.trim()) return null;
  return /\b(call|called|calling|phone|phoned|rang)\b/i.test(note) ? 'call' : null;
}

function inferWaitRoute(
  closedReason: WaitClosureReason,
  kind: WaitKind,
  followUpDefault: FollowUpKind | null | undefined,
  note: string | null | undefined,
): WaitRoute | null {
  const byReason = routeFromClosureReason(closedReason);
  if (byReason) return byReason;
  const byNote = routeFromCallNote(note);
  if (byNote) return byNote;
  if (followUpDefault === 'email') return 'email';
  if (followUpDefault === 'task' || followUpDefault === 'message') return 'task';
  if (kind === 'meeting_ask') return 'meeting';
  return null;
}

function buildClosedItem(params: {
  id: string;
  recorded: boolean;
  kind: WaitKind;
  sourceType: WaitSourceType | null;
  sourceId: string | null;
  title: string;
  waitingOn: string;
  closedAt: string;
  closedReason: WaitClosureReason;
  person?: WaitPerson | null;
  sinceDate?: string | null;
  followUpDefault?: FollowUpKind | null;
  note?: string | null;
  jobId?: string | null;
  today: string;
  timeZone?: string;
  evidence?: WaitingEvidence;
}): WaitingClosedItem {
  const title = params.title.trim() || 'Wait';
  const waitingOn = params.waitingOn.trim() || 'someone';
  const reason = reasonLine(params.closedReason);
  const whenLabel = closedWhenLabel(params.closedAt, params.today, params.timeZone);
  const unblocked = unblockedLine(params.jobId, params.evidence);
  const route = inferWaitRoute(params.closedReason, params.kind, params.followUpDefault, params.note);
  const line = `${title} — ${reason} ${whenLabel}.${unblocked ? ` ${unblocked}` : ''}`;
  return {
    id: params.id,
    recorded: params.recorded,
    kind: params.kind,
    sourceType: params.sourceType,
    sourceId: params.sourceId,
    title,
    waitingOn,
    closedAt: params.closedAt,
    closedReason: params.closedReason,
    person: params.person ?? null,
    route,
    sinceDate: params.sinceDate ?? null,
    reasonLine: reason,
    whenLabel,
    unblocked,
    line,
  };
}

function normalizeKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

const INTERNAL_WAIT_TITLE_PREFIX = /^(?:task offer|pushed task|job handover|meeting handover):\s*/i;

/** Strip internal labels from a wait title before the screen shows it. */
export function waitDisplayTitle(title: string): string {
  let clean = title.trim();
  while (INTERNAL_WAIT_TITLE_PREFIX.test(clean)) {
    clean = clean.replace(INTERNAL_WAIT_TITLE_PREFIX, '').trim();
  }
  if (!clean) return 'Wait';
  return clean.charAt(0).toLocaleUpperCase() + clean.slice(1);
}

function senderMatchStrength(waitingOn: string, fromAddress: string): 'strong' | 'weak' | 'none' {
  const email = fromAddress.trim().toLowerCase();
  if (!email) return 'none';
  const waiting = waitingOn.trim().toLowerCase();
  if (!waiting) return 'none';
  if (waiting.includes('@')) return waiting === email ? 'strong' : 'none';
  const local = email.split('@')[0] ?? '';
  const localNorm = normalizeKey(local);
  const waitNorm = normalizeKey(waiting);
  if (!localNorm || !waitNorm) return 'none';
  if (waitNorm === localNorm) return 'strong';
  const localParts = local.split(/[._-]+/).map(normalizeKey).filter(Boolean);
  if (localParts.join('') === waitNorm) return 'strong';
  if (localParts.includes(waitNorm)) return 'strong';
  const waitParts = waiting.split(/[\s._-]+/).map(normalizeKey).filter(Boolean);
  if (waitParts.some((part) => localParts.includes(part)) || localNorm.includes(waitNorm) || waitNorm.includes(localNorm)) {
    return 'weak';
  }
  return 'none';
}

const TITLE_STOP_WORDS = new Set([
  'this', 'that', 'with', 'from', 'your', 'about', 'have', 'been', 'will', 'into',
  'wait', 'waiting', 'them', 'they', 'their', 'what', 'when', 'where', 'which',
]);

function titleTokens(title: string): string[] {
  return title
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 4 && !TITLE_STOP_WORDS.has(word));
}

function textHasTitleToken(title: string, text: string): boolean {
  const tokens = titleTokens(title);
  if (tokens.length === 0) return true;
  const haystack = ` ${text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).join(' ')} `;
  return tokens.some((token) => haystack.includes(` ${token} `));
}

function afterWaitStart(at: string, record: WaitingRecord): boolean {
  // The wait's own start date is the authority when it is known. A reply or
  // completion before that date is stale and never closes the wait.
  if (record.sinceDate) return at.slice(0, 10) >= record.sinceDate;
  const created = Date.parse(record.createdAt);
  const when = Date.parse(at);
  if (Number.isFinite(created) && Number.isFinite(when) && when <= created) return false;
  return true;
}

type Closure = {
  reason: WaitClosureReason;
  closedAt: string;
};

function closureFromEmailReply(record: WaitingRecord, evidence: WaitingEvidence | undefined): { closure: Closure | null; note: string | null } {
  if (record.kind !== 'email') return { closure: null, note: null };
  const replies = [...(evidence?.replies ?? [])].sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
  if (replies.length === 0) return { closure: null, note: null };
  let weakNote: string | null = null;
  for (const reply of replies) {
    const strength = senderMatchStrength(record.waitingOn, reply.fromAddress);
    if (strength === 'none') continue;
    if (strength === 'weak') {
      weakNote = `The sender ${reply.fromAddress} does not fully match ${record.waitingOn}.`;
      continue;
    }
    if (!afterWaitStart(reply.receivedAt, record) || reply.receivedDate < (record.sinceDate ?? '')) {
      weakNote = `A message from ${reply.fromAddress} is older than this wait.`;
      continue;
    }
    const content = `${reply.subject ?? ''} ${reply.body ?? ''}`;
    if (!textHasTitleToken(record.title, content)) {
      weakNote = `A message from ${reply.fromAddress} arrived, but it does not mention ${record.title}.`;
      continue;
    }
    return { closure: { reason: 'reply_email', closedAt: reply.receivedAt }, note: null };
  }
  return { closure: null, note: weakNote };
}

function closureFromOffer(record: WaitingRecord, evidence: WaitingEvidence | undefined): { closure: Closure | null; note: string | null } {
  const events = evidence?.offers ?? [];
  const linked = record.sourceType === 'offer' && record.sourceId
    ? events.find((event) => event.id === record.sourceId)
    : undefined;
  const byText = linked ?? (record.kind === 'team_task'
    ? events.find((event) => normalizeKey(event.title) === normalizeKey(record.title)
      && senderMatchStrength(record.waitingOn, `${normalizeKey(event.waitingOn)}@local`) === 'strong')
    : undefined);
  if (!byText) return { closure: null, note: null };
  if (byText.status === 'accepted') {
    if (!byText.resolvedAt || !afterWaitStart(byText.resolvedAt, record)) {
      return { closure: null, note: byText.resolvedAt ? 'The team task acceptance is older than this wait.' : 'The team task was accepted, but no acceptance time is stored.' };
    }
    return { closure: { reason: 'team_task_accepted', closedAt: byText.resolvedAt }, note: null };
  }
  if (byText.status === 'declined' || byText.status === 'cancelled') {
    const at = byText.resolvedAt;
    if (!at || !afterWaitStart(at, record)) {
      return { closure: null, note: at ? 'The team task answer is older than this wait.' : 'The team task was answered, but no answer time is stored.' };
    }
    return { closure: { reason: byText.status === 'declined' ? 'team_task_declined' : 'team_task_cancelled', closedAt: at }, note: null };
  }
  if (byText.taskStatus === 'done') {
    if (!byText.taskCompletedAt || !afterWaitStart(byText.taskCompletedAt, record)) {
      return { closure: null, note: byText.taskCompletedAt ? 'The team task completion is older than this wait.' : 'The team task is done, but no completion time is stored.' };
    }
    return { closure: { reason: 'team_task_completed', closedAt: byText.taskCompletedAt }, note: null };
  }
  return { closure: null, note: null };
}

function closureFromAssignment(record: WaitingRecord, evidence: WaitingEvidence | undefined): { closure: Closure | null; note: string | null } {
  const events = evidence?.assignments ?? [];
  const linked = record.sourceType === 'assignment' && record.sourceId
    ? events.find((event) => event.id === record.sourceId)
    : undefined;
  if (!linked) return { closure: null, note: null };
  if (linked.doneAt) {
    if (!afterWaitStart(linked.doneAt, record)) {
      return { closure: null, note: 'The handover completion is older than this wait.' };
    }
    return { closure: { reason: 'handover_completed', closedAt: linked.doneAt }, note: null };
  }
  if (linked.status === 'cancelled') {
    return {
      closure: null,
      note: linked.cancelledAt
        ? 'The handover was cancelled before it was done.'
        : 'The handover was cancelled, but no cancellation time is stored.',
    };
  }
  return { closure: null, note: null };
}

function closureFromMeeting(record: WaitingRecord, evidence: WaitingEvidence | undefined): { closure: Closure | null; note: string | null } {
  if (record.kind !== 'meeting_ask') return { closure: null, note: null };
  const meetings = evidence?.meetings ?? [];
  if (record.sourceType === 'meeting' && record.sourceId) {
    const meeting = meetings.find((item) => item.id === record.sourceId);
    if (!meeting) return { closure: null, note: 'The linked meeting was not found.' };
    if (meeting.status !== 'completed') return { closure: null, note: 'The linked meeting is not marked done.' };
    if (!meeting.completedAt || !afterWaitStart(meeting.completedAt, record)) {
      return { closure: null, note: meeting.completedAt ? 'The meeting completion is older than this wait.' : 'The linked meeting is marked done, but it has no completion time.' };
    }
    return { closure: { reason: 'meeting_completed', closedAt: meeting.completedAt }, note: null };
  }
  const hasCompleted = meetings.some((item) => item.status === 'completed');
  return {
    closure: null,
    note: hasCompleted ? 'A completed meeting exists, but this wait is not linked to it.' : null,
  };
}

function closureFromRecordOutcome(record: WaitingRecord): Closure | null {
  if (record.kind !== 'quote' || !record.outcome) return null;
  const at = record.outcomeAt ?? record.closedAt ?? null;
  if (!at) return null;
  return {
    reason: record.outcome === 'accepted' ? 'quote_accepted' : 'quote_declined',
    closedAt: at,
  };
}

function closureForOpenRecord(record: WaitingRecord, evidence: WaitingEvidence | undefined): { closure: Closure | null; note: string | null } {
  const outcome = closureFromRecordOutcome(record);
  if (outcome) return { closure: outcome, note: null };
  const checks = [
    closureFromEmailReply(record, evidence),
    closureFromOffer(record, evidence),
    closureFromAssignment(record, evidence),
    closureFromMeeting(record, evidence),
  ];
  const closure = checks.find((item) => item.closure)?.closure ?? null;
  if (closure) return { closure, note: null };
  const note = checks.find((item) => item.note)?.note ?? null;
  return { closure: null, note };
}

function recordJobId(record: WaitingRecord, evidence: WaitingEvidence | undefined): string | null {
  if (record.jobId) return record.jobId;
  if (record.sourceType === 'job' && record.sourceId) return record.sourceId;
  if (record.sourceType === 'offer' && record.sourceId) {
    return evidence?.offers?.find((item) => item.id === record.sourceId)?.jobId ?? null;
  }
  if (record.sourceType === 'assignment' && record.sourceId) {
    return evidence?.assignments?.find((item) => item.id === record.sourceId)?.jobId ?? null;
  }
  if (record.sourceType === 'meeting' && record.sourceId) {
    return evidence?.meetings?.find((item) => item.id === record.sourceId)?.jobId ?? null;
  }
  return null;
}

function offerTaskDone(event: OfferEvidence | undefined): boolean {
  return event?.taskStatus != null && ['done', 'completed', 'closed'].includes(String(event.taskStatus).toLowerCase());
}

function inferClosedOffer(
  offer: InferredOffer,
  event: OfferEvidence | undefined,
  evidence: WaitingEvidence | undefined,
  today: string,
): WaitingClosedItem | null {
  if (!event) return null;
  let reason: WaitClosureReason | null = null;
  let closedAt: string | null = null;
  if (offerTaskDone(event)) {
    closedAt = event.taskCompletedAt ?? event.resolvedAt ?? null;
    if (closedAt) reason = 'team_task_completed';
  } else if (event.status === 'accepted' && offer.offerState === 'pending' && event.resolvedAt) {
    reason = 'team_task_accepted';
    closedAt = event.resolvedAt;
  } else if ((event.status === 'declined' || event.status === 'cancelled') && event.resolvedAt) {
    reason = event.status === 'declined' ? 'team_task_declined' : 'team_task_cancelled';
    closedAt = event.resolvedAt;
  }
  if (!reason || !closedAt) return null;
  const prefix = offer.offerState === 'pending' ? 'Task offer' : 'Pushed task';
  return buildClosedItem({
    id: `offer:${offer.id}`,
    recorded: false,
    kind: 'team_task',
    sourceType: 'offer',
    sourceId: offer.id,
    title: `${prefix}: ${offer.title}`,
    waitingOn: offer.waitingOn,
    person: offer.person ?? event.person ?? null,
    sinceDate: offer.sinceDate,
    closedAt,
    closedReason: reason,
    jobId: offer.jobId ?? event.jobId ?? null,
    today,
    evidence,
  });
}

function inferClosedOfferEvent(
  event: OfferEvidence,
  openOfferIds: Set<string>,
  evidence: WaitingEvidence | undefined,
  today: string,
): WaitingClosedItem | null {
  if (openOfferIds.has(event.id)) return null;
  const taskDone = offerTaskDone(event);
  if (event.status === 'pending' && !taskDone) return null;
  let reason: WaitClosureReason | null = null;
  let closedAt: string | null = null;
  if (taskDone) {
    closedAt = event.taskCompletedAt ?? event.resolvedAt ?? null;
    if (closedAt) reason = 'team_task_completed';
  } else if (event.status === 'accepted') {
    if (event.resolvedAt) {
      reason = 'team_task_accepted';
      closedAt = event.resolvedAt;
    }
  } else if (event.status === 'declined' || event.status === 'cancelled') {
    if (event.resolvedAt) {
      reason = event.status === 'declined' ? 'team_task_declined' : 'team_task_cancelled';
      closedAt = event.resolvedAt;
    }
  }
  if (!reason || !closedAt) return null;
  return buildClosedItem({
    id: `offer:${event.id}`,
    recorded: false,
    kind: 'team_task',
    sourceType: 'offer',
    sourceId: event.id,
    title: `Task offer: ${event.title}`,
    waitingOn: event.waitingOn,
    person: event.person ?? null,
    sinceDate: event.createdAt ? event.createdAt.slice(0, 10) : null,
    closedAt,
    closedReason: reason,
    jobId: event.jobId ?? null,
    today,
    evidence,
  });
}

function inferClosedAssignment(
  assignment: InferredAssignment,
  event: AssignmentEvidence | undefined,
  evidence: WaitingEvidence | undefined,
  today: string,
): WaitingClosedItem | null {
  if (!event || assignment.kind === 'meeting') {
    // Meeting handovers still close when done; keep both kinds.
  }
  if (!event) return null;
  let reason: WaitClosureReason | null = null;
  let closedAt: string | null = null;
  if (event.doneAt) {
    reason = 'handover_completed';
    closedAt = event.doneAt;
  } else if (event.status === 'cancelled' && event.cancelledAt) {
    reason = 'handover_cancelled';
    closedAt = event.cancelledAt;
  }
  if (!reason || !closedAt) return null;
  const prefix = assignment.kind === 'job' ? 'Job handover' : 'Meeting handover';
  return buildClosedItem({
    id: `assignment:${assignment.id}`,
    recorded: false,
    kind: 'team_task',
    sourceType: 'assignment',
    sourceId: assignment.id,
    title: `${prefix}: ${assignment.title}`,
    waitingOn: assignment.waitingOn,
    person: assignment.person ?? event.person ?? null,
    sinceDate: assignment.sinceDate,
    closedAt,
    closedReason: reason,
    jobId: assignment.jobId ?? event.jobId ?? null,
    today,
    evidence,
  });
}

function inferClosedAssignmentEvent(
  event: AssignmentEvidence,
  openAssignmentIds: Set<string>,
  evidence: WaitingEvidence | undefined,
  today: string,
): WaitingClosedItem | null {
  if (openAssignmentIds.has(event.id)) return null;
  let reason: WaitClosureReason | null = null;
  let closedAt: string | null = null;
  if (event.doneAt) {
    reason = 'handover_completed';
    closedAt = event.doneAt;
  } else if (event.status === 'cancelled' && event.cancelledAt) {
    reason = 'handover_cancelled';
    closedAt = event.cancelledAt;
  }
  if (!reason || !closedAt) return null;
  const prefix = event.kind === 'job' ? 'Job handover' : 'Meeting handover';
  return buildClosedItem({
    id: `assignment:${event.id}`,
    recorded: false,
    kind: 'team_task',
    sourceType: 'assignment',
    sourceId: event.id,
    title: `${prefix}: ${event.title}`,
    waitingOn: event.waitingOn,
    person: event.person ?? null,
    sinceDate: event.createdAt ? event.createdAt.slice(0, 10) : null,
    closedAt,
    closedReason: reason,
    jobId: event.jobId ?? null,
    today,
    evidence,
  });
}

/**
 * Build the plain waiting list and the closed list from recorded waits and
 * real team or email evidence. Only open recorded waits can close; a closed
 * wait is never reopened by a stale reply, offer or meeting.
 */
export function buildWaitingOn(input: BuildWaitingOnInput): WaitingOnResult {
  const today = input.today;
  const timeZone = input.timeZone;
  const evidence = input.evidence;
  const items: WaitingItem[] = [];
  const closed: WaitingClosedItem[] = [];
  const pendingRecords: Array<{ record: WaitingRecord; evidenceNote: string | null }> = [];
  const openOffers: InferredOffer[] = [];
  const openAssignments: InferredAssignment[] = [];
  const recordedSourceKeys = new Set<string>();
  const recordedOpenSemanticKeys = new Set<string>();
  const closedSemanticKeys = new Set<string>();
  const normalizeTitleKey = (title: string) => waitDisplayTitle(title).toLowerCase().replace(/\s+/g, ' ');
  const semanticKey = (kind: WaitKind, title: string, waitingOn: string) =>
    `${kind}:${normalizeTitleKey(title)}:${waitingOn.trim().toLowerCase()}`;
  const taskKeyOf = (title: string, waitingOn: string) =>
    `${normalizeKey(waitDisplayTitle(title))}|${normalizeKey(waitingOn)}`;
  const sourceKeyOf = (sourceType: string | null | undefined, sourceId: string | null | undefined) =>
    sourceType && sourceId ? `${sourceType}:${sourceId}` : null;

  const owner = input.owner ?? null;
  const ownerNames = new Set<string>();
  const ownerTokens = new Set<string>();
  const addOwnerValue = (raw: string | null | undefined) => {
    if (!raw || !raw.trim()) return;
    const text = raw.trim();
    const norm = normalizeKey(text);
    if (norm) ownerNames.add(norm);
    if (text.includes('@')) {
      const local = normalizeKey(text.split('@')[0] ?? '');
      if (local) ownerNames.add(local);
      return;
    }
    const parts = text.split(/\s+/).map(normalizeKey).filter(Boolean);
    if (parts.length > 1) {
      for (const part of parts) if (part.length >= 3) ownerTokens.add(part);
    }
  };
  addOwnerValue(owner?.name);
  addOwnerValue(owner?.email);
  const isSelfWait = (waitingOn: string, person?: WaitPerson | null): boolean => {
    if (owner?.id && (person?.key === `user:${owner.id}` || person?.key === owner.id)) return true;
    for (const raw of [waitingOn, person?.name ?? '']) {
      const text = raw.trim();
      if (!text) continue;
      const norm = normalizeKey(text);
      if (!norm) continue;
      if (ownerNames.has(norm) || ownerTokens.has(norm)) return true;
      if (text.includes('@')) {
        const local = normalizeKey(text.split('@')[0] ?? '');
        if (local && ownerNames.has(local)) return true;
      }
    }
    return false;
  };

  for (const record of input.records ?? []) {
    if (isSelfWait(record.waitingOn, record.person)) continue;
    const sourceKey = sourceKeyOf(record.sourceType, record.sourceId);
    if (sourceKey) recordedSourceKeys.add(sourceKey);
    const storedClosedAt = record.closedAt ?? record.resolvedAt ?? null;
    if (storedClosedAt) {
      const reason = record.closedReason ?? (record.kind === 'quote' && record.outcome
        ? (record.outcome === 'accepted' ? 'quote_accepted' : 'quote_declined')
        : 'owner_closed');
      closed.push(buildClosedItem({
        id: record.id,
        recorded: true,
        kind: record.kind,
        sourceType: record.sourceType,
        sourceId: record.sourceId,
        title: record.title,
        waitingOn: record.waitingOn,
        person: record.person ?? null,
        sinceDate: record.sinceDate ?? record.createdAt.slice(0, 10),
        closedAt: storedClosedAt,
        closedReason: reason,
        followUpDefault: record.followUpDefault,
        note: record.note,
        jobId: recordJobId(record, evidence),
        today,
        timeZone,
        evidence,
      }));
      continue;
    }

    const { closure, note } = closureForOpenRecord(record, evidence);
    if (closure) {
      closed.push(buildClosedItem({
        id: record.id,
        recorded: true,
        kind: record.kind,
        sourceType: record.sourceType,
        sourceId: record.sourceId,
        title: record.title,
        waitingOn: record.waitingOn,
        person: record.person ?? null,
        sinceDate: record.sinceDate ?? record.createdAt.slice(0, 10),
        closedAt: closure.closedAt,
        closedReason: closure.reason,
        followUpDefault: record.followUpDefault,
        note: record.note,
        jobId: recordJobId(record, evidence),
        today,
        timeZone,
        evidence,
      }));
      continue;
    }
    pendingRecords.push({ record, evidenceNote: note });
    recordedOpenSemanticKeys.add(semanticKey(record.kind, record.title, record.waitingOn));
  }

  const openOfferIds = new Set((input.offers ?? []).map((offer) => offer.id));
  const handledOfferIds = new Set<string>();
  const openOfferSemanticKeys = new Set<string>();
  for (const offer of input.offers ?? []) {
    if (handledOfferIds.has(offer.id)) continue;
    handledOfferIds.add(offer.id);
    if (isSelfWait(offer.waitingOn, offer.person)) continue;
    const sourceKey = sourceKeyOf('offer', offer.id);
    const semantic = semanticKey('team_task', offer.title, offer.waitingOn);
    if ((sourceKey && recordedSourceKeys.has(sourceKey)) || recordedOpenSemanticKeys.has(semantic)) continue;
    const event = evidence?.offers?.find((item) => item.id === offer.id);
    const closedOffer = inferClosedOffer(offer, event, evidence, today);
    if (closedOffer) {
      closed.push(closedOffer);
      closedSemanticKeys.add(semantic);
      continue;
    }
    if (event && (event.status === 'declined' || event.status === 'cancelled' || offerTaskDone(event))) continue;
    if (openOfferSemanticKeys.has(semantic)) continue;
    openOfferSemanticKeys.add(semantic);
    openOffers.push(offer);
  }
  for (const event of evidence?.offers ?? []) {
    if (handledOfferIds.has(event.id)) continue;
    if (isSelfWait(event.waitingOn, event.person)) {
      handledOfferIds.add(event.id);
      continue;
    }
    const sourceKey = sourceKeyOf('offer', event.id);
    const semantic = semanticKey('team_task', event.title, event.waitingOn);
    if ((sourceKey && recordedSourceKeys.has(sourceKey)) || recordedOpenSemanticKeys.has(semantic) || closedSemanticKeys.has(semantic)) continue;
    const closedOffer = inferClosedOfferEvent(event, openOfferIds, evidence, today);
    if (closedOffer) {
      handledOfferIds.add(event.id);
      closedSemanticKeys.add(semantic);
      closed.push(closedOffer);
    }
  }

  const openAssignmentIds = new Set((input.assignments ?? []).map((assignment) => assignment.id));
  const handledAssignmentIds = new Set<string>();
  const openAssignmentSemanticKeys = new Set<string>();
  for (const assignment of input.assignments ?? []) {
    if (handledAssignmentIds.has(assignment.id)) continue;
    handledAssignmentIds.add(assignment.id);
    if (isSelfWait(assignment.waitingOn, assignment.person)) continue;
    const sourceKey = sourceKeyOf('assignment', assignment.id);
    const semantic = semanticKey('team_task', assignment.title, assignment.waitingOn);
    if ((sourceKey && recordedSourceKeys.has(sourceKey)) || recordedOpenSemanticKeys.has(semantic)) continue;
    const event = evidence?.assignments?.find((item) => item.id === assignment.id);
    const closedAssignment = inferClosedAssignment(assignment, event, evidence, today);
    if (closedAssignment) {
      closed.push(closedAssignment);
      closedSemanticKeys.add(semantic);
      continue;
    }
    if (event && (event.status === 'cancelled' || event.doneAt)) continue;
    if (openAssignmentSemanticKeys.has(semantic)) continue;
    openAssignmentSemanticKeys.add(semantic);
    openAssignments.push(assignment);
  }
  for (const event of evidence?.assignments ?? []) {
    if (handledAssignmentIds.has(event.id)) continue;
    if (isSelfWait(event.waitingOn, event.person)) {
      handledAssignmentIds.add(event.id);
      continue;
    }
    const sourceKey = sourceKeyOf('assignment', event.id);
    const semantic = semanticKey('team_task', event.title, event.waitingOn);
    if ((sourceKey && recordedSourceKeys.has(sourceKey)) || recordedOpenSemanticKeys.has(semantic) || closedSemanticKeys.has(semantic)) continue;
    const closedAssignment = inferClosedAssignmentEvent(event, openAssignmentIds, evidence, today);
    if (closedAssignment) {
      handledAssignmentIds.add(event.id);
      closedSemanticKeys.add(semantic);
      closed.push(closedAssignment);
    }
  }

  // A stored closure is the current record. Drop duplicate projections of the
  // same closure (recorded wait + inferred event, or repeated pushes) before
  // anything reads the closed list or learns from it.
  closed.sort((a, b) => Number(b.recorded) - Number(a.recorded) || b.closedAt.localeCompare(a.closedAt));
  const seenClosedSource = new Set<string>();
  const seenClosedRecordedSemantic = new Set<string>();
  const seenClosedInferredSemantic = new Set<string>();
  const dedupedClosed = closed.filter((item) => {
    if (isSelfWait(item.waitingOn, item.person)) return false;
    const sourceKey = sourceKeyOf(item.sourceType, item.sourceId);
    if (sourceKey) {
      if (seenClosedSource.has(sourceKey)) return false;
      seenClosedSource.add(sourceKey);
    }
    const semantic = semanticKey(item.kind, item.title, item.waitingOn);
    if (item.recorded) {
      // Distinct stored waits are real history even when their title repeats.
      seenClosedRecordedSemantic.add(semantic);
      return true;
    }
    if (seenClosedRecordedSemantic.has(semantic) || seenClosedInferredSemantic.has(semantic)) return false;
    seenClosedInferredSemantic.add(semantic);
    return true;
  });
  closed.length = 0;
  closed.push(...dedupedClosed);
  const closedTaskKeys = new Set(dedupedClosed.map((item) => taskKeyOf(item.title, item.waitingOn)));
  const closedSourceKeys = new Set<string>();
  for (const item of dedupedClosed) {
    const sourceKey = sourceKeyOf(item.sourceType, item.sourceId);
    if (sourceKey) closedSourceKeys.add(sourceKey);
  }

  // Learn from real opened-to-closed history. The loader passes local-zone
  // samples; pure callers derive them from closed records by calendar date.
  const history: WaitDurationSample[] = input.timing?.history ?? closed.flatMap((item) => {
    if (!item.sinceDate) return [];
    const closedOn = localDateForInstant(item.closedAt, timeZone) ?? item.closedAt.slice(0, 10);
    const days = calendarDaysBetween(item.sinceDate, closedOn);
    if (days == null || days < 0) return [];
    return [{
      kind: item.kind,
      days,
      closedOn,
      personKey: item.person?.key ?? null,
      personName: item.person?.name ?? null,
    }];
  });
  const timing = learnWaitTiming({ history, overrides: input.timing?.overrides, today });
  const timingByKind = Object.fromEntries(timing.map((item) => [item.kind, item])) as Record<WaitKind, WaitTiming>;
  // Route history comes from real closes only. A close with no stored route
  // does not vote and never becomes a guess.
  const routeHistory: WaitRouteSample[] = input.timing?.routeHistory ?? closed.flatMap((item) => {
    if (!item.route) return [];
    return [{
      kind: item.kind,
      route: item.route,
      closedOn: localDateForInstant(item.closedAt, timeZone) ?? item.closedAt.slice(0, 10),
      personKey: item.person?.key ?? null,
      personName: item.person?.name ?? null,
    }];
  });
  const routeTiming = learnWaitRouteTiming({ history: routeHistory, today });
  const routeOverridePeople: WaitPersonRef[] = (input.timing?.personRouteOverrides ?? [])
    .filter((override) => override.key.trim() && WAIT_KINDS.includes(override.kind) && WAIT_ROUTES.includes(override.route))
    .map((override) => ({
      key: override.key.trim(),
      name: override.name?.trim() || 'Person',
      kind: override.kind,
    }));
  // Reply windows come from real close instants in NZ time.
  const windowHistory: WaitWindowSample[] = input.timing?.windowHistory ?? closed.flatMap((item) => {
    const clock = nzClockParts(item.closedAt);
    if (!clock) return [];
    return [{
      kind: item.kind,
      weekday: clock.weekday,
      minute: clock.minute,
      personKey: item.person?.key ?? null,
      personName: item.person?.name ?? null,
    }];
  });
  const windowTiming = learnWaitWindowTiming({ history: windowHistory });
  const windowOverridePeople: WaitPersonRef[] = (input.timing?.personWindowOverrides ?? [])
    .filter((override) => override.key.trim() && WAIT_KINDS.includes(override.kind) && WAIT_WINDOW_SLOTS.includes(override.slot))
    .map((override) => ({
      key: override.key.trim(),
      name: override.name?.trim() || 'Person',
      kind: override.kind,
    }));
  const people: WaitPersonRef[] = [
    ...closed.filter((item) => item.person).map((item) => ({ ...item.person!, kind: item.kind })),
    ...pendingRecords.filter((item) => item.record.person).map((item) => ({ ...item.record.person!, kind: item.record.kind })),
    ...openOffers.filter((offer) => offer.person).map((offer) => ({ ...offer.person!, kind: 'team_task' as WaitKind })),
    ...openAssignments.filter((assignment) => assignment.person).map((assignment) => ({ ...assignment.person!, kind: 'team_task' as WaitKind })),
    ...routeOverridePeople,
    ...windowOverridePeople,
  ];
  const personTiming = learnPersonWaitTiming({
    history,
    overrides: input.timing?.personOverrides,
    kindTiming: timing,
    people,
    today,
  });
  const personRouteTiming = learnPersonRouteTiming({
    history: routeHistory,
    overrides: input.timing?.personRouteOverrides,
    kindTiming: routeTiming,
    people,
    today,
  });
  const personWindowTiming = learnPersonWindowTiming({
    history: windowHistory,
    overrides: input.timing?.personWindowOverrides,
    kindTiming: windowTiming,
    people,
  });
  const currentMinute = (() => {
    if (!input.now) return 0;
    const clock = nzClockParts(input.now);
    if (!clock) return 0;
    if (clock.date === today) return clock.minute;
    return clock.date > today ? 1439 : 0;
  })();

  for (const { record, evidenceNote } of pendingRecords) {
    const person = record.person ?? null;
    items.push(buildItem({
      id: record.id,
      recorded: true,
      kind: record.kind,
      sourceType: record.sourceType,
      sourceId: record.sourceId,
      title: record.title,
      waitingOn: record.waitingOn,
      person,
      sinceDate: record.sinceDate,
      followUpOn: record.followUpOn,
      followUpKind: record.followUpDefault,
      note: record.note,
      evidenceNote,
      timing: resolveWaitTiming(record.kind, person, timingByKind[record.kind], personTiming),
      route: resolveWaitRoute(record.kind, person, routeTiming, personRouteTiming),
      window: resolveWaitWindow(record.kind, person, windowTiming, personWindowTiming),
      currentMinute,
      today,
    }));
  }

  for (const offer of openOffers) {
    const event = evidence?.offers?.find((item) => item.id === offer.id);
    const prefix = offer.offerState === 'pending' ? 'Task offer' : 'Pushed task';
    let evidenceNote: string | null = null;
    if (offer.offerState === 'accepted' && event?.taskStatus === 'done' && !event.taskCompletedAt) {
      evidenceNote = 'The team task is done, but no completion time is stored.';
    }
    const person = offer.person ?? event?.person ?? null;
    items.push(buildItem({
      id: `offer:${offer.id}`,
      recorded: false,
      kind: 'team_task',
      sourceType: 'offer',
      sourceId: offer.id,
      title: `${prefix}: ${offer.title}`,
      waitingOn: offer.waitingOn,
      person,
      sinceDate: offer.sinceDate,
      followUpOn: null,
      followUpKind: null,
      note: null,
      evidenceNote,
      timing: resolveWaitTiming('team_task', person, timingByKind.team_task, personTiming),
      route: resolveWaitRoute('team_task', person, routeTiming, personRouteTiming),
      window: resolveWaitWindow('team_task', person, windowTiming, personWindowTiming),
      currentMinute,
      today,
    }));
  }

  for (const assignment of openAssignments) {
    const event = evidence?.assignments?.find((item) => item.id === assignment.id);
    let evidenceNote: string | null = null;
    if (event?.status === 'cancelled' && !event.cancelledAt) {
      evidenceNote = 'The handover was cancelled, but no cancellation time is stored.';
    }
    const prefix = assignment.kind === 'job' ? 'Job handover' : 'Meeting handover';
    const person = assignment.person ?? event?.person ?? null;
    items.push(buildItem({
      id: `assignment:${assignment.id}`,
      recorded: false,
      kind: 'team_task',
      sourceType: 'assignment',
      sourceId: assignment.id,
      title: `${prefix}: ${assignment.title}`,
      waitingOn: assignment.waitingOn,
      person,
      sinceDate: assignment.sinceDate,
      followUpOn: null,
      followUpKind: null,
      note: null,
      evidenceNote,
      timing: resolveWaitTiming('team_task', person, timingByKind.team_task, personTiming),
      route: resolveWaitRoute('team_task', person, routeTiming, personRouteTiming),
      window: resolveWaitWindow('team_task', person, windowTiming, personWindowTiming),
      currentMinute,
      today,
    }));
  }

  // Hide open items already closed by real evidence or a completed task, and
  // collapse duplicate open projections of the same task for the same person.
  const seenOpenTaskKeys = new Set<string>();
  const visibleItems: WaitingItem[] = [];
  for (const item of items) {
    if (isSelfWait(item.waitingOn, item.person)) continue;
    const sourceKey = sourceKeyOf(item.sourceType, item.sourceId);
    if (sourceKey && closedSourceKeys.has(sourceKey)) continue;
    const taskKey = taskKeyOf(item.title, item.waitingOn);
    if (!item.recorded && closedTaskKeys.has(taskKey)) continue;
    if (seenOpenTaskKeys.has(taskKey)) continue;
    seenOpenTaskKeys.add(taskKey);
    visibleItems.push(item);
  }
  items.length = 0;
  items.push(...visibleItems);

  // One quiet suggestion for a new ask that is ready to go out: an open
  // recorded wait with no start date yet. Same learned windows and owner
  // overrides as Waiting. Never shown when the window is already now, never
  // repeated after it has been seen or confirmed, and never more than one.
  const askCandidates: AskWindowSuggestion[] = [];
  for (const { record } of pendingRecords) {
    if (record.sinceDate || record.askWindowSeenAt || record.askWindowConfirmedAt) continue;
    if (!WAIT_KINDS.includes(record.kind)) continue;
    const person = record.person ?? null;
    const window = resolveWaitWindow(record.kind, person, windowTiming, personWindowTiming);
    if (!window) continue;
    const range = WINDOW_RANGES[window.slot];
    const todayWeekday = weekdayOfIso(today);
    const todayMatchesWindow = todayWeekday != null
      && (window.weekday != null ? window.weekday === todayWeekday : !window.weekdaysOnly || (todayWeekday !== 0 && todayWeekday !== 6));
    const inWindowNow = todayMatchesWindow && (
      range.start < range.end
        ? currentMinute >= range.start && currentMinute < range.end
        : currentMinute >= range.start || currentMinute < range.end
    );
    if (inWindowNow) continue;
    const next = nextReplyWindow(today, currentMinute, window);
    if (!next) continue;
    const dayName = WAIT_WEEKDAY_NAMES[next.weekday];
    const label = `${dayName} ${WAIT_WINDOW_LABELS[window.slot]}`;
    const personName = person?.name?.trim() || record.waitingOn.trim() || 'someone';
    const ask = record.title.trim() || 'Ask';
    const slotPlural = window.slot === 'afternoon' ? 'afternoons' : `${window.slot}s`;
    const reason = window.basis === 'person_override'
      ? `Your chosen window is ${label}.`
      : window.weekday != null
        ? window.basis === 'person_learned' && personName !== 'someone'
          ? `${personName} answers on ${dayName} ${slotPlural}.`
          : `Replies for ${WAIT_KIND_LABELS[record.kind].toLowerCase()} usually come on ${dayName} ${slotPlural}.`
        : window.basis === 'person_learned' && personName !== 'someone'
          ? `${personName} answers in the ${window.slot}.`
          : `Replies for ${WAIT_KIND_LABELS[record.kind].toLowerCase()} usually come in the ${window.slot}.`;
    const nextStep = 'send it then';
    askCandidates.push({
      waitId: record.id,
      person,
      personName,
      kind: record.kind,
      kindLabel: WAIT_KIND_LABELS[record.kind],
      ask,
      weekday: next.weekday,
      slot: window.slot,
      label,
      reason,
      nextStep,
      line: `For ${personName}: ${ask}. Suggested window: ${label}. Next step: ${nextStep}.`,
      source: window.basis,
      sampleCount: window.sampleCount,
      ownerConfirms: true,
      startDate: next.date,
      startMinute: next.startMinute,
      endMinute: next.endMinute,
    });
  }
  askCandidates.sort((a, b) => a.startDate.localeCompare(b.startDate)
    || a.startMinute - b.startMinute
    || a.waitId.localeCompare(b.waitId));
  const askSuggestion = askCandidates[0] ?? null;

  if (items.length === 0) {
    return {
      line: 'Nothing is waiting on anyone.',
      items: [],
      closed,
      empty: true,
      today,
      evidence,
      timing,
      personTiming,
      routeTiming,
      personRouteTiming,
      windowTiming,
      personWindowTiming,
      askSuggestion,
    };
  }

  return {
    line: items.length === 1 ? '1 wait is open.' : `${items.length} waits are open.`,
    items,
    closed,
    empty: false,
    today,
    evidence,
    timing,
    personTiming,
    routeTiming,
    personRouteTiming,
    windowTiming,
    personWindowTiming,
    askSuggestion,
  };
}
