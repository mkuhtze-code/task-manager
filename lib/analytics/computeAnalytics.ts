/**
 * Analytics — pure calculations behind the Analytics page.
 *
 * Reads the owner's real history: finished and open tasks, estimates, real
 * measured minutes where they exist, planned days, job/place links, meetings
 * and prediction history. Every number returned here is counted from those
 * rows; nothing is filled in, smoothed or invented. Small and empty accounts
 * get plain zeroes and honest insight lines instead of placeholder charts.
 */

import {
  buildEntityDictionaries,
  capitalize,
  dateLabel,
  daysBetween,
  fmtMins,
  jaccard,
  kindTokensFor,
  median,
  rawWords,
  resolveClient,
  resolvePlace,
  slotLabel,
  stemWord,
  titleCase,
  tokenizeWords,
  zonedParts,
  type PatternJob,
  type PatternMeeting,
  type PatternPrediction,
  type PatternTask,
  type Phrase,
  type RawEntitySource,
  type ZonedParts,
} from '@/lib/patterns/generatePatterns';

export type AnalyticsRange = 30 | 90 | 365;
export type BreakdownDimension = 'kind' | 'place' | 'client' | 'job';
export type AnalyticsTask = PatternTask;
export type AnalyticsMeeting = PatternMeeting;
export type AnalyticsJob = PatternJob;
export type AnalyticsPrediction = PatternPrediction;

export type ComputeAnalyticsInput = {
  doneTasks: AnalyticsTask[];
  openTasks: AnalyticsTask[];
  meetings: AnalyticsMeeting[];
  jobs: AnalyticsJob[];
  predictions: AnalyticsPrediction[];
  now: string;
  timeZone?: string | null;
  rangeDays: AnalyticsRange;
  kindFilter?: string | null;
};

export type TaskRef = {
  id: string;
  text: string;
  date: string | null;
  dateLabel: string;
  meta: string;
  ageDays?: number | null;
  overdue?: boolean;
  stuck?: boolean;
};

export type AnalyticsBucket = {
  key: string;
  label: string;
  fullLabel: string;
  startDate: string;
  endDate: string;
  count: number;
  tasks: TaskRef[];
};

export type BreakdownRow = {
  key: string;
  label: string;
  count: number;
  tasks: TaskRef[];
  plannedMins: number;
  plannedCount: number;
  measuredCount: number;
  measuredMins: number;
  measuredSource: 'tasks' | 'prediction' | null;
  medianEstimateMins: number | null;
  medianMeasuredMins: number | null;
  overrun: boolean;
  overrunRatio: number | null;
};

export type WeekdayRow = {
  weekday: number;
  label: string;
  name: string;
  count: number;
  sharePct: number;
  perWeek: number;
  tasks: TaskRef[];
};

export type PeriodRow = {
  key: string;
  label: string;
  count: number;
  sharePct: number;
  tasks: TaskRef[];
};

export type MeetingWeekdayRow = {
  weekday: number;
  label: string;
  name: string;
  count: number;
  mins: number;
  sharePct: number;
  meetings: TaskRef[];
};

export type MeetingSlot = {
  key: string;
  label: string;
  weekday: number;
  count: number;
  mins: number;
  sharePct: number;
  meetings: TaskRef[];
};

export type OpenAgeBucket = {
  key: string;
  label: string;
  count: number;
  tasks: TaskRef[];
};

export type AnalyticsResult = {
  rangeDays: AnalyticsRange;
  rangeName: string;
  rangeStart: string;
  rangeEnd: string;
  rangeLabel: string;
  timeZone: string | null;
  coverage: {
    doneLoaded: number;
    doneInRange: number;
    openLoaded: number;
    meetingsInRange: number;
    predictionsLoaded: number;
    predictionsUsed: number;
    jobsLoaded: number;
  };
  completed: {
    total: number;
    thisMonth: number;
    lastMonth: number;
    monthChangePct: number | null;
    weeklyAverage: number;
    monthlyAverage: number;
    weeklyBuckets: AnalyticsBucket[];
    monthlyBuckets: AnalyticsBucket[];
    activeWeeks: number;
    chartReady: boolean;
    insight: string;
  };
  onTime: {
    plannedCount: number;
    onTimeCount: number;
    slippedCount: number;
    onTimePct: number | null;
    slippedPct: number | null;
    medianSlipDays: number | null;
    maxSlipDays: number | null;
    slippedOver3Days: number;
    untrackedCount: number;
    onTimeTasks: TaskRef[];
    slippedTasks: TaskRef[];
    chartReady: boolean;
    insight: string;
  };
  time: {
    breakdown: Record<BreakdownDimension, BreakdownRow[]>;
    kindOptions: Array<{ key: string; label: string; count: number }>;
    insightByDimension: Record<BreakdownDimension, string>;
    coverageByDimension: Record<BreakdownDimension, { included: number; withoutLabel: number }>;
    totalPlannedMins: number;
    totalMeasuredMins: number;
    finishedTasks: number;
    filteredTasks: number;
    estimatedTasks: number;
    measuredTasks: number;
    kindFilter: string | null;
    kindFilterLabel: string | null;
  };
  when: {
    weekdays: WeekdayRow[];
    periods: PeriodRow[];
    busiestWeekday: WeekdayRow | null;
    busiestHour: { hour: number; label: string; count: number } | null;
    byTenAmPct: number | null;
    byTenAmCount: number;
    medianFinishMinutes: number | null;
    medianFinishLabel: string | null;
    chartReady: boolean;
    insight: string;
  };
  open: {
    total: number;
    overdue: number;
    pastPlanned: number;
    stuck: number;
    medianAgeDays: number | null;
    oldestAgeDays: number | null;
    ageBuckets: OpenAgeBucket[];
    oldest: TaskRef[];
    overdueTasks: TaskRef[];
    stuckTasks: TaskRef[];
    pastPlannedTasks: TaskRef[];
    chartReady: boolean;
    insight: string;
  };
  meetings: {
    count: number;
    totalMins: number;
    avgMins: number | null;
    weekdays: MeetingWeekdayRow[];
    busiestWeekday: MeetingWeekdayRow | null;
    slots: MeetingSlot[];
    topSlot: MeetingSlot | null;
    chartReady: boolean;
    insight: string;
  };
};

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const DIMENSION_LABEL: Record<BreakdownDimension, string> = {
  kind: 'kind of work',
  place: 'place',
  client: 'client',
  job: 'job',
};
const DIMENSION_ORDER: BreakdownDimension[] = ['kind', 'place', 'client', 'job'];
const RANGE_NAME: Record<AnalyticsRange, string> = {
  30: '30 days',
  90: '90 days',
  365: '12 months',
};

/* ── Small helpers ──────────────────────────────────────────────── */

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function pct(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 100);
}

function fmtDur(mins: number | null | undefined): string {
  if (mins == null || !Number.isFinite(mins) || mins <= 0) return '0m';
  return fmtMins(mins);
}

function fmtDays(days: number | null | undefined): string {
  if (days == null || !Number.isFinite(days)) return '0 days';
  const rounded = Math.abs(days - Math.round(days)) < 0.05 ? Math.round(days) : round1(days);
  return `${rounded} ${rounded === 1 ? 'day' : 'days'}`;
}

function rateText(value: number, total: number): string {
  if (total > 0 && value === 0) return '<0.1';
  return String(value);
}

function countWord(count: number, singular = 'task', plural = 'tasks'): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

function fmtRatio(ratio: number | null): string {
  if (ratio == null || !Number.isFinite(ratio)) return '';
  return `${round1(ratio)}x`;
}

function pluralDay(name: string): string {
  return `${name}s`;
}

function validYmd(value: string | null | undefined): string | null {
  if (!value) return null;
  const text = String(value).trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (!match) return null;
  const ymd = `${match[1]}-${match[2]}-${match[3]}`;
  const ms = Date.parse(`${ymd}T00:00:00.000Z`);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString().slice(0, 10) === ymd ? ymd : null;
}

function ymdMs(ymd: string): number {
  return Date.parse(`${ymd}T00:00:00.000Z`);
}

function addDaysYmd(ymd: string, delta: number): string {
  return new Date(ymdMs(ymd) + delta * DAY_MS).toISOString().slice(0, 10);
}

function weekdayOfYmd(ymd: string): number {
  return new Date(ymdMs(ymd)).getUTCDay();
}

function startOfWeekYmd(ymd: string): string {
  const weekday = weekdayOfYmd(ymd);
  return addDaysYmd(ymd, -((weekday + 6) % 7));
}

function startOfMonthYmd(ymd: string): string {
  return `${ymd.slice(0, 8)}01`;
}

function addMonthsYmd(ymd: string, delta: number): string {
  const year = Number(ymd.slice(0, 4));
  const monthIndex = Number(ymd.slice(5, 7)) - 1 + delta;
  const newYear = year + Math.floor(monthIndex / 12);
  const newMonth = ((monthIndex % 12) + 12) % 12;
  return `${String(newYear).padStart(4, '0')}-${String(newMonth + 1).padStart(2, '0')}-01`;
}

function shortYmd(ymd: string, includeYear = false): string {
  const year = Number(ymd.slice(0, 4));
  const month = Number(ymd.slice(5, 7));
  const day = Number(ymd.slice(8, 10));
  const base = `${day} ${MONTH_SHORT[month - 1]}`;
  return includeYear ? `${base} ${year}` : base;
}

function ymdLabel(ymd: string, nowYear: number): string {
  const year = Number(ymd.slice(0, 4));
  return shortYmd(ymd, year !== nowYear);
}

function monthShort(ymd: string): string {
  return MONTH_SHORT[Number(ymd.slice(5, 7)) - 1];
}

function monthLong(ymd: string): string {
  return `${MONTH_LONG[Number(ymd.slice(5, 7)) - 1]} ${ymd.slice(0, 4)}`;
}

function validPositive(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

function estimateMinsFor(task: AnalyticsTask): number | null {
  return validPositive(task.estimate_mins);
}

function measuredMinsFor(task: AnalyticsTask): number | null {
  if (
    typeof task.actual_mins === 'number' &&
    Number.isFinite(task.actual_mins) &&
    task.actual_mins >= 1 &&
    task.actual_source !== 'lifecycle'
  ) {
    return task.actual_mins;
  }
  if (typeof task.logged_mins === 'number' && Number.isFinite(task.logged_mins) && task.logged_mins >= 1) {
    return task.logged_mins;
  }
  return null;
}

/** The day a finished task was planned for, if the data records one. */
function plannedYmdFor(task: AnalyticsTask, completedParts: ZonedParts, timeZone?: string | null): string | null {
  const surface = validYmd(task.surface_date);
  if (surface) return surface;
  const due = validYmd(task.due_date);
  if (due) return due;
  if (task.source === 'planned' && task.created_at) {
    return zonedParts(task.created_at, timeZone)?.date ?? null;
  }
  return null;
}

/* ── Meeting timing ─────────────────────────────────────────────── */

function normalizeClock(text: string | null | undefined): string {
  const raw = (text ?? '').trim();
  const match = /^(\d{1,2}):(\d{2})/.exec(raw);
  if (!match) return '12:00';
  const hour = Math.min(23, Math.max(0, Number(match[1])));
  const minute = Math.min(59, Math.max(0, Number(match[2])));
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function meetingParts(meeting: AnalyticsMeeting, timeZone?: string | null): ZonedParts | null {
  const start = (meeting.start_time ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(start)) {
    const parsed = zonedParts(start, timeZone);
    if (parsed) return parsed;
    const ymd = validYmd(start);
    if (ymd) return zonedParts(`${ymd}T12:00:00`, timeZone);
  }
  const clock = normalizeClock(start);
  const planned = validYmd(meeting.planned_date);
  if (planned) {
    const parsed = zonedParts(`${planned}T${clock}:00`, timeZone);
    if (parsed) return parsed;
    return zonedParts(`${planned}T12:00:00`, timeZone);
  }
  if (meeting.created_at) {
    const created = zonedParts(meeting.created_at, timeZone);
    if (created) {
      const parsed = zonedParts(`${created.date}T${clock}:00`, timeZone);
      if (parsed) return parsed;
      return created;
    }
  }
  return null;
}

/* ── Prepared finished tasks ────────────────────────────────────── */

type KindGroupInfo = {
  key: string;
  label: string;
  tokens: Set<string>;
};

type PreparedTask = {
  task: AnalyticsTask;
  parts: ZonedParts;
  completedAt: string;
  ymd: string;
  dateLabelText: string;
  estimate: number | null;
  measured: number | null;
  kindKey: string;
  kindLabel: string;
  placeKey: string | null;
  placeLabel: string | null;
  clientKey: string | null;
  clientLabel: string | null;
  jobKey: string | null;
  jobLabel: string | null;
  plannedYmd: string | null;
  slipDays: number | null;
};

function kindLabelFromMembers(members: Array<{ text: string; tokens: Set<string> }>): {
  keyTokens: string[];
  label: string;
} {
  const counts = new Map<string, number>();
  for (const member of members) {
    for (const token of member.tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
  }
  const firstText = members[0]?.text.toLowerCase() ?? '';
  const order = new Map<string, number>();
  rawWords(firstText).forEach((word, index) => {
    const stemmed = stemWord(word);
    if (!order.has(stemmed)) order.set(stemmed, index);
  });
  const rank = (token: string) => order.get(token) ?? 999;
  const threshold = members.length <= 2 ? 0.4 : 0.6;
  const shared = [...counts.entries()]
    .filter(([, count]) => count / Math.max(1, members.length) >= threshold)
    .sort((a, b) => b[1] - a[1] || rank(a[0]) - rank(b[0]))
    .map(([token]) => token);
  const fallback = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || rank(a[0]) - rank(b[0]))
    .map(([token]) => token);
  const chosen = (shared.length > 0 ? shared : fallback).slice(0, 2);
  const displayCounts = new Map<string, Map<string, number>>();
  for (const member of members) {
    for (const word of rawWords(member.text)) {
      const stem = stemWord(word);
      const map = displayCounts.get(stem) ?? new Map<string, number>();
      map.set(word, (map.get(word) ?? 0) + 1);
      displayCounts.set(stem, map);
    }
  }
  const display = (token: string) => {
    const map = displayCounts.get(token);
    if (!map) return token;
    return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
  };
  return {
    keyTokens: chosen.length > 0 ? chosen : fallback,
    label: chosen.map(display).join(' ') || 'other work',
  };
}

function groupKindsForTasks(
  tasks: Array<{ id: string; text: string; tokens: Set<string> }>
): Map<string, KindGroupInfo> {
  const groups: Array<{ rep: Set<string>; members: Array<{ id: string; text: string; tokens: Set<string> }> }> = [];
  for (const task of tasks) {
    let best: (typeof groups)[number] | null = null;
    let bestScore = 0;
    for (const group of groups) {
      const score = jaccard(task.tokens, group.rep);
      if (score > bestScore) {
        bestScore = score;
        best = group;
      }
    }
    if (best && bestScore >= 0.45) {
      best.members.push(task);
    } else {
      groups.push({ rep: task.tokens, members: [task] });
    }
  }
  const byTaskId = new Map<string, KindGroupInfo>();
  const usedKeys = new Set<string>();
  let groupIndex = 0;
  for (const group of groups) {
    const { keyTokens, label } = kindLabelFromMembers(group.members);
    let key = keyTokens.join('-') || 'other';
    if (usedKeys.has(key)) key = `${key}-${groupIndex + 1}`;
    usedKeys.add(key);
    groupIndex += 1;
    const info: KindGroupInfo = {
      key,
      label,
      tokens: new Set(keyTokens.length > 0 ? keyTokens : [...group.rep]),
    };
    for (const member of group.members) byTaskId.set(member.id, info);
  }
  return byTaskId;
}

function taskMeta(estimate: number | null, measured: number | null): string {
  const parts: string[] = [];
  if (estimate != null) parts.push(`planned ${fmtDur(estimate)}`);
  if (measured != null) parts.push(`took ${fmtDur(measured)}`);
  else parts.push('no timer');
  return parts.join(' · ');
}

function taskRefFor(prepared: PreparedTask, extraMeta?: string): TaskRef {
  const meta = [taskMeta(prepared.estimate, prepared.measured), extraMeta].filter(Boolean).join(' · ');
  return {
    id: prepared.task.id,
    text: prepared.task.text,
    date: prepared.completedAt,
    dateLabel: prepared.dateLabelText,
    meta,
  };
}

/* ── Prediction samples ─────────────────────────────────────────── */

type PredictionSample = {
  id: string;
  kindKey: string;
  when: string;
  ymd: string;
  dateLabelText: string;
  estimate: number;
  actual: number;
  text: string;
};

function predictionKindMatch(
  prediction: AnalyticsPrediction,
  kindGroups: KindGroupInfo[],
  entitiesForText: (text: string) => Phrase[]
): string | null {
  const text = String(prediction.task_text ?? '');
  if (!text) return null;
  const tokens = kindTokensFor(text, entitiesForText(text));
  const clusterTokens = new Set(
    prediction.cluster_label ? tokenizeWords(String(prediction.cluster_label)) : []
  );
  let bestKey: string | null = null;
  let bestScore = 0;
  for (const group of kindGroups) {
    const score = Math.max(
      jaccard(tokens, group.tokens),
      clusterTokens.size > 0 ? jaccard(clusterTokens, group.tokens) : 0
    );
    if (score > bestScore) {
      bestScore = score;
      bestKey = group.key;
    }
  }
  return bestScore >= 0.45 ? bestKey : null;
}

/* ── Open task refs ─────────────────────────────────────────────── */

type OpenPrepared = {
  task: AnalyticsTask;
  createdYmd: string | null;
  dateLabelText: string;
  ageDays: number;
  dueDaysPast: number | null;
  plannedDaysPast: number | null;
  overdue: boolean;
  stuck: boolean;
  ref: TaskRef;
};

function openRefMeta(item: Omit<OpenPrepared, 'ref'>, nowYear: number): string {
  const parts: string[] = [];
  if (item.createdYmd) parts.push(`${item.ageDays} ${item.ageDays === 1 ? 'day' : 'days'} old`);
  else parts.push('added date unknown');
  if (item.dueDaysPast != null && item.dueDaysPast > 0) {
    parts.push(`due ${fmtDays(item.dueDaysPast)} ago`);
  } else if (item.task.due_date) {
    const due = validYmd(item.task.due_date);
    if (due) parts.push(`due ${shortYmd(due, due.slice(0, 4) !== String(nowYear))}`);
  }
  if (item.plannedDaysPast != null && item.plannedDaysPast > 0) {
    parts.push(`planned ${fmtDays(item.plannedDaysPast)} ago`);
  }
  if (item.stuck) parts.push('stuck');
  return parts.join(' · ');
}

/* ── Main calculation ───────────────────────────────────────────── */

export function computeAnalytics(input: ComputeAnalyticsInput): AnalyticsResult {
  const {
    doneTasks,
    openTasks,
    meetings,
    jobs,
    predictions,
    now,
    timeZone = null,
    rangeDays,
    kindFilter = null,
  } = input;

  const nowParts = zonedParts(now, timeZone);
  const nowYmd = nowParts?.date ?? now.slice(0, 10);
  const nowYear = nowParts?.year ?? (Number(nowYmd.slice(0, 4)) || new Date().getUTCFullYear());
  const rangeEnd = nowYmd;
  const rangeStart = addDaysYmd(nowYmd, -(rangeDays - 1));
  const rangeName = RANGE_NAME[rangeDays] ?? `${rangeDays} days`;
  const startLabel = ymdLabel(rangeStart, nowYear);
  const endLabel = ymdLabel(rangeEnd, nowYear);
  const rangeLabel = `${startLabel} – ${endLabel}`;

  const jobsById = new Map<string, AnalyticsJob>();
  for (const job of jobs) jobsById.set(job.id, job);

  /* — Finished tasks, entities and kinds — */

  const doneAll: PreparedTask[] = [];
  const preliminary: Array<{ task: AnalyticsTask; parts: ZonedParts; completedAt: string }> = [];
  for (const task of doneTasks) {
    if (task.status !== 'done' || !task.completed_at) continue;
    const parts = zonedParts(task.completed_at, timeZone);
    if (!parts) continue;
    preliminary.push({ task, parts, completedAt: task.completed_at });
  }

  const entitySources: RawEntitySource[] = [
    ...preliminary.map(({ task }) => ({
      id: `done:${task.id}`,
      text: task.text,
      location_text: task.location_text,
      job_id: task.job_id,
    })),
    ...openTasks.map((task) => ({
      id: `open:${task.id}`,
      text: task.text,
      location_text: task.location_text,
      job_id: task.job_id,
    })),
    ...meetings.map((meeting) => ({
      id: `meeting:${meeting.id}`,
      text: meeting.text,
      location_text: meeting.location_text,
      job_id: meeting.job_id,
      isMeeting: true,
    })),
  ];
  const dictionaries = buildEntityDictionaries(entitySources, jobs);

  const kindInputs: Array<{ id: string; text: string; tokens: Set<string>; entities: Phrase[] }> = [];
  for (const row of preliminary) {
    const place = resolvePlace(row.task.text, row.task.location_text, row.task.job_id, jobsById, dictionaries);
    const client = resolveClient(row.task.text, row.task.job_id, jobsById, dictionaries);
    const entities = [place, client].filter((item): item is Phrase => item != null);
    let tokens = kindTokensFor(row.task.text, entities);
    if (tokens.size === 0) tokens = new Set(tokenizeWords(row.task.text));
    if (tokens.size === 0) tokens = new Set(['other']);
    kindInputs.push({ id: row.task.id, text: row.task.text, tokens, entities });
  }
  const kindByTaskId = groupKindsForTasks(
    kindInputs.map(({ id, text, tokens }) => ({ id, text, tokens }))
  );
  const kindInfoById = new Map<string, KindGroupInfo>();
  for (const info of kindByTaskId.values()) kindInfoById.set(info.key, info);
  const kindInfos = [...kindInfoById.values()];

  for (const row of preliminary) {
    const { task, parts, completedAt } = row;
    const place = resolvePlace(task.text, task.location_text, task.job_id, jobsById, dictionaries);
    const client = resolveClient(task.text, task.job_id, jobsById, dictionaries);
    const kind = kindByTaskId.get(task.id) ?? { key: 'other', label: 'other work', tokens: new Set(['other']) };
    const job = task.job_id ? jobsById.get(task.job_id) : undefined;
    const jobLabel = task.job_id
      ? (job?.name ? String(job.name) : job?.client ? String(job.client) : 'Unnamed job')
      : null;
    const plannedYmd = plannedYmdFor(task, parts, timeZone);
    let slipDays: number | null = null;
    if (plannedYmd) {
      const diff = daysBetween(parts.date, plannedYmd);
      if (diff != null) slipDays = diff;
    }
    doneAll.push({
      task,
      parts,
      completedAt,
      ymd: parts.date,
      dateLabelText: dateLabel(completedAt, timeZone, nowYear),
      estimate: estimateMinsFor(task),
      measured: measuredMinsFor(task),
      kindKey: kind.key,
      kindLabel: kind.label,
      placeKey: place?.key ?? null,
      placeLabel: place ? titleCase(place.key) : null,
      clientKey: client?.key ?? null,
      clientLabel: client ? titleCase(client.key) : null,
      jobKey: task.job_id ?? null,
      jobLabel,
      plannedYmd,
      slipDays,
    });
  }

  const inRange = (ymd: string) => ymd >= rangeStart && ymd <= rangeEnd;
  const doneWindow = doneAll.filter((row) => inRange(row.ymd));

  const kindOptionsMap = new Map<string, { key: string; label: string; count: number }>();
  for (const row of doneWindow) {
    const found = kindOptionsMap.get(row.kindKey);
    if (found) found.count += 1;
    else kindOptionsMap.set(row.kindKey, { key: row.kindKey, label: row.kindLabel, count: 1 });
  }
  const kindOptions = [...kindOptionsMap.values()].sort(
    (a, b) => b.count - a.count || a.label.localeCompare(b.label)
  );
  const activeKindFilter = kindFilter && kindOptionsMap.has(kindFilter) ? kindFilter : null;
  const filteredWindow = activeKindFilter
    ? doneWindow.filter((row) => row.kindKey === activeKindFilter)
    : doneWindow;
  const kindFilterLabel = activeKindFilter
    ? (kindOptionsMap.get(activeKindFilter)?.label ?? activeKindFilter)
    : null;

  /* — Completed over time — */

  const weeklyStartMap = new Map<string, PreparedTask[]>();
  const monthlyMap = new Map<string, PreparedTask[]>();
  for (const row of doneWindow) {
    const weekStart = startOfWeekYmd(row.ymd);
    const weekList = weeklyStartMap.get(weekStart) ?? [];
    weekList.push(row);
    weeklyStartMap.set(weekStart, weekList);
    const monthKey = row.ymd.slice(0, 7);
    const monthList = monthlyMap.get(monthKey) ?? [];
    monthList.push(row);
    monthlyMap.set(monthKey, monthList);
  }

  const weeklyBuckets: AnalyticsBucket[] = [];
  let cursor = startOfWeekYmd(rangeStart);
  while (cursor <= rangeEnd) {
    const bucketEnd = addDaysYmd(cursor, 6);
    const bucketTasks = (weeklyStartMap.get(cursor) ?? [])
      .slice()
      .sort((a, b) => b.completedAt.localeCompare(a.completedAt));
    weeklyBuckets.push({
      key: cursor,
      label: shortYmd(cursor),
      fullLabel: `Week of ${shortYmd(cursor)}`,
      startDate: cursor,
      endDate: bucketEnd > rangeEnd ? rangeEnd : bucketEnd,
      count: bucketTasks.length,
      tasks: bucketTasks.map((row) => taskRefFor(row)),
    });
    cursor = addDaysYmd(cursor, 7);
  }

  const monthlyBuckets: AnalyticsBucket[] = [];
  cursor = startOfMonthYmd(rangeStart);
  const lastMonthStart = startOfMonthYmd(rangeEnd);
  while (cursor <= lastMonthStart) {
    const key = cursor.slice(0, 7);
    const nextMonth = addMonthsYmd(cursor, 1);
    const bucketTasks = (monthlyMap.get(key) ?? [])
      .slice()
      .sort((a, b) => b.completedAt.localeCompare(a.completedAt));
    monthlyBuckets.push({
      key,
      label: monthShort(cursor),
      fullLabel: monthLong(cursor),
      startDate: cursor,
      endDate: addDaysYmd(nextMonth, -1),
      count: bucketTasks.length,
      tasks: bucketTasks.map((row) => taskRefFor(row)),
    });
    cursor = nextMonth;
  }

  const thisMonthKey = rangeEnd.slice(0, 7);
  const lastMonthKey = addMonthsYmd(startOfMonthYmd(rangeEnd), -1).slice(0, 7);
  let thisMonth = 0;
  let lastMonth = 0;
  for (const row of doneAll) {
    const key = row.ymd.slice(0, 7);
    if (key === thisMonthKey) thisMonth += 1;
    if (key === lastMonthKey) lastMonth += 1;
  }
  const monthChangePct =
    lastMonth > 0 ? Math.round(((thisMonth - lastMonth) / lastMonth) * 100) : null;
  const activeWeeks = weeklyBuckets.filter((bucket) => bucket.count > 0).length;
  const weeklyAverage = round1(doneWindow.length / (rangeDays / 7));
  const monthlyAverage = round1(doneWindow.length / (rangeDays / 30.4375));
  const completedChartReady = doneWindow.length >= 2 && activeWeeks >= 2;

  let monthCompare = '';
  if (lastMonth === 0) monthCompare = `last month had 0`;
  else if (monthChangePct == null) monthCompare = `last month had ${lastMonth}`;
  else if (monthChangePct > 0) monthCompare = `up ${monthChangePct}% on last month (${lastMonth})`;
  else if (monthChangePct < 0) monthCompare = `down ${Math.abs(monthChangePct)}% on last month (${lastMonth})`;
  else monthCompare = `level with last month (${lastMonth})`;
  const completedInsight =
    doneWindow.length === 0
      ? `No finished tasks in the last ${rangeName}.`
      : `${countWord(doneWindow.length)} finished in the last ${rangeName} (${rateText(weeklyAverage, doneWindow.length)} a week). This month so far: ${thisMonth}, ${monthCompare}.`;

  /* — On time vs slipped — */

  const plannedRows = doneWindow.filter((row) => row.plannedYmd != null && row.slipDays != null);
  const onTimeRows = plannedRows.filter((row) => (row.slipDays as number) <= 0);
  const slippedRows = plannedRows.filter((row) => (row.slipDays as number) > 0);
  const slipValues = slippedRows.map((row) => row.slipDays as number);
  const medianSlipDays = slipValues.length > 0 ? median(slipValues) : null;
  const maxSlipDays = slipValues.length > 0 ? Math.max(...slipValues) : null;
  const onTimePct = plannedRows.length > 0 ? pct(onTimeRows.length, plannedRows.length) : null;
  const slippedPct = plannedRows.length > 0 ? 100 - (onTimePct as number) : null;
  const untrackedCount = doneWindow.length - plannedRows.length;
  const onTimeTasks = onTimeRows
    .slice()
    .sort((a, b) => b.completedAt.localeCompare(a.completedAt))
    .map((row) => taskRefFor(row, row.slipDays != null && row.slipDays < 0 ? `${fmtDays(-row.slipDays)} early` : 'on time'));
  const slippedTasks = slippedRows
    .slice()
    .sort((a, b) => (b.slipDays as number) - (a.slipDays as number))
    .map((row) => taskRefFor(row, `${fmtDays(row.slipDays)} late`));
  const onTimeChartReady = plannedRows.length >= 3;
  let onTimeInsight: string;
  if (plannedRows.length === 0) {
    onTimeInsight = `No finished tasks in this range had a planned day.`;
  } else if (slippedRows.length === 0) {
    onTimeInsight = `All ${plannedRows.length} planned ${plannedRows.length === 1 ? 'task' : 'tasks'} finished on time or early (100% on time).${untrackedCount > 0 ? ` ${untrackedCount} had no planned day.` : ''}`;
  } else {
    onTimeInsight = `${slippedPct}% of planned work slips to another day (${slippedRows.length} of ${plannedRows.length}). When it slips it is usually ${fmtDays(medianSlipDays)} late; worst ${fmtDays(maxSlipDays)}.${untrackedCount > 0 ? ` ${untrackedCount} had no planned day.` : ''}`;
  }

  /* — Prediction samples (fallback real minutes for untimed kinds) — */

  const predictionSamples: PredictionSample[] = [];
  for (let i = 0; i < predictions.length; i += 1) {
    const row = predictions[i];
    if (!row.task_text) continue;
    if (row.actual_source === 'lifecycle') continue;
    const actual = validPositive(row.actual_mins);
    if (actual == null) continue;
    const estimate = validPositive(row.suggested_mins) ?? validPositive(row.estimated_mins);
    if (estimate == null) continue;
    const when = row.completed_at ?? row.logged_at ?? null;
    if (!when) continue;
    const parts = zonedParts(when, timeZone);
    if (!parts || !inRange(parts.date)) continue;
    const kindKey = predictionKindMatch(row, kindInfos, (text) => {
      const place = resolvePlace(text, null, null, jobsById, dictionaries);
      const client = resolveClient(text, null, jobsById, dictionaries);
      return [place, client].filter((item): item is Phrase => item != null);
    });
    if (!kindKey) continue;
    predictionSamples.push({
      id: row.id ?? `prediction:${i}`,
      kindKey,
      when,
      ymd: parts.date,
      dateLabelText: dateLabel(when, timeZone, nowYear),
      estimate,
      actual,
      text: String(row.task_text),
    });
  }
  const predictionUsedIds = new Set<string>();

  /* — Where time goes: breakdown by kind, place, client, job — */

  const dimensionRows: Record<BreakdownDimension, BreakdownRow[]> = {
    kind: [],
    place: [],
    client: [],
    job: [],
  };
  const dimensionCoverage: Record<BreakdownDimension, { included: number; withoutLabel: number }> = {
    kind: { included: filteredWindow.length, withoutLabel: 0 },
    place: { included: 0, withoutLabel: 0 },
    client: { included: 0, withoutLabel: 0 },
    job: { included: 0, withoutLabel: 0 },
  };

  const keyAndLabelFor = (
    dimension: BreakdownDimension,
    row: PreparedTask
  ): { key: string; label: string } | null => {
    if (dimension === 'kind') return { key: row.kindKey, label: row.kindLabel };
    if (dimension === 'place') {
      return row.placeKey && row.placeLabel ? { key: row.placeKey, label: row.placeLabel } : null;
    }
    if (dimension === 'client') {
      return row.clientKey && row.clientLabel ? { key: row.clientKey, label: row.clientLabel } : null;
    }
    return row.jobKey && row.jobLabel ? { key: row.jobKey, label: row.jobLabel } : null;
  };

  for (const dimension of DIMENSION_ORDER) {
    const groups = new Map<string, { label: string; rows: PreparedTask[] }>();
    let withoutLabel = 0;
    for (const row of filteredWindow) {
      const keyLabel = keyAndLabelFor(dimension, row);
      if (!keyLabel) {
        withoutLabel += 1;
        continue;
      }
      const found = groups.get(keyLabel.key);
      if (found) found.rows.push(row);
      else groups.set(keyLabel.key, { label: keyLabel.label, rows: [row] });
    }
    dimensionCoverage[dimension] = { included: filteredWindow.length - withoutLabel, withoutLabel };

    const built: BreakdownRow[] = [];
    for (const [key, group] of groups.entries()) {
      const sortedTasks = group.rows.slice().sort((a, b) => b.completedAt.localeCompare(a.completedAt));
      const plannedCount = group.rows.filter((row) => row.estimate != null).length;
      const plannedMins = group.rows.reduce((sum, row) => sum + (row.estimate ?? 0), 0);
      const timedRows = group.rows.filter((row) => row.measured != null);
      let measuredCount = timedRows.length;
      let measuredMins = timedRows.reduce((sum, row) => sum + (row.measured ?? 0), 0);
      let medianEstimate = timedRows.length
        ? median(timedRows.map((row) => row.estimate).filter((value): value is number => value != null))
        : null;
      let medianMeasured = timedRows.length ? median(timedRows.map((row) => row.measured as number)) : null;
      let measuredSource: 'tasks' | 'prediction' | null = timedRows.length > 0 ? 'tasks' : null;
      let distinctMeasuredDays = new Set(timedRows.map((row) => row.ymd)).size;

      if (dimension === 'kind' && timedRows.length === 0) {
        const samples = predictionSamples.filter((sample) => sample.kindKey === key);
        if (samples.length > 0) {
          measuredCount = samples.length;
          measuredMins = samples.reduce((sum, sample) => sum + sample.actual, 0);
          medianEstimate = median(samples.map((sample) => sample.estimate));
          medianMeasured = median(samples.map((sample) => sample.actual));
          measuredSource = 'prediction';
          distinctMeasuredDays = new Set(samples.map((sample) => sample.ymd)).size;
          for (const sample of samples) predictionUsedIds.add(sample.id);
        } else {
          medianEstimate = null;
          medianMeasured = null;
        }
      }

      const overrun =
        measuredCount >= 3 &&
        distinctMeasuredDays >= 2 &&
        medianEstimate != null &&
        medianMeasured != null &&
        medianMeasured > medianEstimate * 1.25 &&
        medianMeasured - medianEstimate >= 10;
      const overrunRatio =
        overrun && medianEstimate && medianMeasured ? medianMeasured / Math.max(medianEstimate, 1) : null;

      built.push({
        key,
        label: group.label,
        count: group.rows.length,
        tasks: sortedTasks.map((row) => taskRefFor(row)),
        plannedMins,
        plannedCount,
        measuredCount,
        measuredMins,
        measuredSource,
        medianEstimateMins: medianEstimate,
        medianMeasuredMins: medianMeasured,
        overrun,
        overrunRatio,
      });
    }
    built.sort(
      (a, b) => b.plannedMins - a.plannedMins || b.count - a.count || a.label.localeCompare(b.label)
    );
    dimensionRows[dimension] = built;
  }

  const insightByDimension = {} as Record<BreakdownDimension, string>;
  for (const dimension of DIMENSION_ORDER) {
    const rows = dimensionRows[dimension];
    if (rows.length === 0) {
      if (doneWindow.length === 0) {
        insightByDimension[dimension] = `No finished tasks in the last ${rangeName}.`;
      } else if (activeKindFilter) {
        insightByDimension[dimension] = `No finished tasks of “${kindFilterLabel}” in this range have a ${DIMENSION_LABEL[dimension]} set.`;
      } else {
        insightByDimension[dimension] = `No finished tasks in this range have a ${DIMENSION_LABEL[dimension]} set.`;
      }
      continue;
    }
    const top = rows[0];
    const over = rows
      .filter((row) => row.overrun)
      .sort((a, b) => (b.overrunRatio ?? 0) - (a.overrunRatio ?? 0))[0];
    const pieces: string[] = [];
    if (dimension === 'kind') {
      if (top.plannedMins > 0) {
        pieces.push(
          `Most planned time goes to ${top.label}: ${fmtDur(top.plannedMins)} across ${countWord(top.count)}.`
        );
      } else {
        pieces.push(`${capitalize(top.label)} has the most finished tasks: ${top.count}.`);
      }
    } else if (top.plannedMins > 0) {
      pieces.push(
        `Most planned time is at ${top.label}: ${fmtDur(top.plannedMins)} across ${countWord(top.count)}.`
      );
    } else {
      pieces.push(`Most finished tasks are at ${top.label}: ${top.count}.`);
    }
    if (over && over.medianMeasuredMins != null && over.medianEstimateMins != null) {
      pieces.push(
        `${capitalize(over.label)} runs over: median ${fmtDur(over.medianMeasuredMins)} against ${fmtDur(over.medianEstimateMins)} planned (${fmtRatio(over.overrunRatio)}, ${over.measuredCount} ${over.measuredSource === 'prediction' ? 'timed predictions' : 'timed tasks'}).`
      );
    } else {
      const measuredInFiltered = filteredWindow.filter((row) => row.measured != null).length;
      if (measuredInFiltered > 0) {
        pieces.push(
          `${measuredInFiltered} of ${countWord(filteredWindow.length)} finished ${filteredWindow.length === 1 ? 'task has' : 'tasks have'} real minutes.`
        );
      } else {
        pieces.push('No real minutes recorded here; planned time comes from estimates only.');
      }
    }
    insightByDimension[dimension] = pieces.join(' ');
  }

  const totalPlannedMins = filteredWindow.reduce((sum, row) => sum + (row.estimate ?? 0), 0);
  const totalMeasuredMins = filteredWindow.reduce((sum, row) => sum + (row.measured ?? 0), 0);
  const estimatedTasks = filteredWindow.filter((row) => row.estimate != null).length;
  const measuredTasks = filteredWindow.filter((row) => row.measured != null).length;

  /* — When you work — */

  const whenRows = doneWindow;
  const weekdayMap = new Map<number, PreparedTask[]>();
  for (const row of whenRows) {
    const list = weekdayMap.get(row.parts.weekday) ?? [];
    list.push(row);
    weekdayMap.set(row.parts.weekday, list);
  }
  const weekdays: WeekdayRow[] = WEEKDAY_ORDER.map((weekday) => {
    const rows = (weekdayMap.get(weekday) ?? []).slice().sort((a, b) => b.completedAt.localeCompare(a.completedAt));
    const count = rows.length;
    return {
      weekday,
      label: DAY_SHORT[weekday],
      name: DAY_NAMES[weekday],
      count,
      sharePct: pct(count, whenRows.length),
      perWeek: rangeDays > 0 ? round1(count / (rangeDays / 7)) : 0,
      tasks: rows.map((row) => taskRefFor(row)),
    };
  });
  const busiestWeekday =
    whenRows.length === 0
      ? null
      : weekdays
          .filter((row) => row.count > 0)
          .sort((a, b) => b.count - a.count || WEEKDAY_ORDER.indexOf(a.weekday) - WEEKDAY_ORDER.indexOf(b.weekday))[0] ?? null;

  const periodsDef: Array<{ key: string; label: string; test: (hour: number) => boolean }> = [
    { key: 'morning', label: 'Morning (5am–12pm)', test: (hour) => hour >= 5 && hour < 12 },
    { key: 'afternoon', label: 'Afternoon (12–5pm)', test: (hour) => hour >= 12 && hour < 17 },
    { key: 'evening', label: 'Evening (5–9pm)', test: (hour) => hour >= 17 && hour < 21 },
    { key: 'night', label: 'Night (9pm–5am)', test: (hour) => hour < 5 || hour >= 21 },
  ];
  const periods: PeriodRow[] = periodsDef.map((period) => {
    const rows = whenRows.filter((row) => period.test(row.parts.hour));
    return {
      key: period.key,
      label: period.label,
      count: rows.length,
      sharePct: pct(rows.length, whenRows.length),
      tasks: rows
        .slice()
        .sort((a, b) => b.completedAt.localeCompare(a.completedAt))
        .map((row) => taskRefFor(row)),
    };
  });

  const hourCounts = new Array<number>(24).fill(0);
  for (const row of whenRows) hourCounts[row.parts.hour] += 1;
  let busiestHour: { hour: number; label: string; count: number } | null = null;
  for (let hour = 0; hour < 24; hour += 1) {
    if (hourCounts[hour] === 0) continue;
    if (!busiestHour || hourCounts[hour] > busiestHour.count) {
      busiestHour = { hour, label: slotLabel(hour * 60), count: hourCounts[hour] };
    }
  }
  const byTenAmCount = whenRows.filter((row) => row.parts.minutesOfDay <= 10 * 60).length;
  const byTenAmPct = whenRows.length > 0 ? pct(byTenAmCount, whenRows.length) : null;
  const medianFinishMinutes =
    whenRows.length > 0 ? median(whenRows.map((row) => row.parts.minutesOfDay)) : null;
  const medianFinishLabel = medianFinishMinutes != null ? slotLabel(medianFinishMinutes) : null;
  const activeWeekdays = weekdays.filter((row) => row.count > 0).length;
  const whenChartReady = whenRows.length >= 3 && activeWeekdays >= 2;
  const whenInsight =
    whenRows.length === 0
      ? `No finished tasks in the last ${rangeName}.`
      : `You finish ${byTenAmPct}% of tasks by 10am (median ${medianFinishLabel}). ${
          busiestWeekday
            ? `${pluralDay(busiestWeekday.name)} are busiest: ${countWord(busiestWeekday.count)}, ${rateText(busiestWeekday.perWeek, busiestWeekday.count)} a week.`
            : ''
        }`.trim();

  /* — Open and ageing — */

  const openBase: Array<Omit<OpenPrepared, 'ref'>> = [];
  for (const task of openTasks) {
    if (task.status === 'done') continue;
    const createdParts = task.created_at ? zonedParts(task.created_at, timeZone) : null;
    const createdYmd = createdParts?.date ?? null;
    const ageRaw = createdYmd ? daysBetween(nowYmd, createdYmd) : null;
    const ageDays = ageRaw != null ? Math.max(0, ageRaw) : 0;
    const dueYmd = validYmd(task.due_date);
    const dueDaysPast = dueYmd ? daysBetween(nowYmd, dueYmd) : null;
    const plannedYmd = validYmd(task.surface_date);
    const plannedDaysPast = plannedYmd ? daysBetween(nowYmd, plannedYmd) : null;
    const overdue = dueDaysPast != null && dueDaysPast > 0;
    const stuck = ageDays >= 30 || (dueDaysPast != null && dueDaysPast >= 7);
    openBase.push({
      task,
      createdYmd,
      dateLabelText: task.created_at ? dateLabel(task.created_at, timeZone, nowYear) : '',
      ageDays,
      dueDaysPast,
      plannedDaysPast,
      overdue,
      stuck,
    });
  }
  const openPrepared: OpenPrepared[] = openBase.map((item) => ({
    ...item,
    ref: {
      id: item.task.id,
      text: item.task.text,
      date: item.task.created_at ?? null,
      dateLabel: item.dateLabelText,
      meta: openRefMeta(item, nowYear),
      ageDays: item.createdYmd ? item.ageDays : null,
      overdue: item.overdue,
      stuck: item.stuck,
    },
  }));
  const openAgeBuckets: OpenAgeBucket[] = [
    { key: '0-7', label: '0–7 days', count: 0, tasks: [] },
    { key: '8-30', label: '8–30 days', count: 0, tasks: [] },
    { key: '31-90', label: '31–90 days', count: 0, tasks: [] },
    { key: '90+', label: 'Over 90 days', count: 0, tasks: [] },
  ];
  for (const item of openPrepared) {
    const bucket =
      item.ageDays <= 7
        ? openAgeBuckets[0]
        : item.ageDays <= 30
          ? openAgeBuckets[1]
          : item.ageDays <= 90
            ? openAgeBuckets[2]
            : openAgeBuckets[3];
    bucket.count += 1;
    bucket.tasks.push(item.ref);
  }
  for (const bucket of openAgeBuckets) {
    bucket.tasks.sort((a, b) => (b.ageDays ?? -1) - (a.ageDays ?? -1) || a.text.localeCompare(b.text));
  }
  const openOldestFirst = openPrepared
    .slice()
    .sort(
      (a, b) =>
        (b.createdYmd ? b.ageDays : -1) - (a.createdYmd ? a.ageDays : -1) ||
        a.task.text.localeCompare(b.task.text)
    );
  const overduePrepared = openPrepared
    .filter((item) => item.overdue)
    .sort((a, b) => (b.dueDaysPast ?? 0) - (a.dueDaysPast ?? 0) || b.ageDays - a.ageDays);
  const stuckPrepared = openPrepared
    .filter((item) => item.stuck)
    .sort((a, b) => b.ageDays - a.ageDays || a.task.text.localeCompare(b.task.text));
  const pastPlannedPrepared = openPrepared
    .filter((item) => item.plannedDaysPast != null && item.plannedDaysPast > 0)
    .sort((a, b) => (b.plannedDaysPast ?? 0) - (a.plannedDaysPast ?? 0));
  const openAges = openPrepared.filter((item) => item.createdYmd).map((item) => item.ageDays);
  const medianAgeDays = openAges.length > 0 ? median(openAges) : null;
  const oldestAgeDays = openOldestFirst.length > 0 && openOldestFirst[0].createdYmd
    ? openOldestFirst[0].ageDays
    : null;
  const openTotal = openPrepared.length;
  let openInsight: string;
  if (openTotal === 0) {
    openInsight = 'No open tasks.';
  } else {
    const oldest = openOldestFirst[0];
    const overduePart = overduePrepared.length === 0 ? 'none overdue' : `${overduePrepared.length} overdue`;
    const stuckPart = stuckPrepared.length === 0 ? 'none stuck' : `${stuckPrepared.length} stuck`;
    const oldestPart =
      oldest && oldest.createdYmd
        ? ` Oldest: “${oldest.task.text}” (${oldest.ageDays} ${oldest.ageDays === 1 ? 'day' : 'days'}).`
        : '';
    openInsight = `${openTotal} open ${openTotal === 1 ? 'task' : 'tasks'}: ${overduePart}, ${stuckPart} (30+ days old or 7+ days overdue).${oldestPart}`;
  }

  /* — Meetings load — */

  const meetingPrepared: Array<{ meeting: AnalyticsMeeting; parts: ZonedParts; mins: number; ref: TaskRef }> = [];
  for (const meeting of meetings) {
    if (meeting.status === 'cancelled' || meeting.status === 'no_show' || meeting.status === 'no-show') continue;
    const parts = meetingParts(meeting, timeZone);
    if (!parts || !inRange(parts.date)) continue;
    const mins = validPositive(meeting.duration_mins) ?? 0;
    const ref: TaskRef = {
      id: meeting.id,
      text: meeting.text,
      date: meeting.start_time && /^\d{4}-/.test(meeting.start_time) ? meeting.start_time : null,
      dateLabel: ymdLabel(parts.date, nowYear),
      meta: `${mins > 0 ? fmtDur(mins) : 'no duration'} · ${DAY_SHORT[parts.weekday]} ${slotLabel(parts.minutesOfDay)}`,
    };
    meetingPrepared.push({ meeting, parts, mins, ref });
  }
  const meetingTotalMins = meetingPrepared.reduce((sum, item) => sum + item.mins, 0);
  const meetingCount = meetingPrepared.length;
  const meetingAvgMins = meetingCount > 0 ? Math.round(meetingTotalMins / meetingCount) : null;
  const meetingWeekdays: MeetingWeekdayRow[] = WEEKDAY_ORDER.map((weekday) => {
    const rows = meetingPrepared.filter((item) => item.parts.weekday === weekday);
    const mins = rows.reduce((sum, item) => sum + item.mins, 0);
    return {
      weekday,
      label: DAY_SHORT[weekday],
      name: DAY_NAMES[weekday],
      count: rows.length,
      mins,
      sharePct: meetingTotalMins > 0 ? pct(mins, meetingTotalMins) : pct(rows.length, meetingCount),
      meetings: rows
        .slice()
        .sort((a, b) => a.parts.minutesOfDay - b.parts.minutesOfDay)
        .map((item) => item.ref),
    };
  });
  const meetingBusiest =
    meetingCount === 0
      ? null
      : meetingWeekdays
          .filter((row) => row.count > 0)
          .sort(
            (a, b) =>
              b.mins - a.mins ||
              b.count - a.count ||
              WEEKDAY_ORDER.indexOf(a.weekday) - WEEKDAY_ORDER.indexOf(b.weekday)
          )[0] ?? null;

  const slotMap = new Map<string, { weekday: number; minutes: number; items: typeof meetingPrepared }>();
  for (const item of meetingPrepared) {
    const key = `${item.parts.weekday}:${item.parts.minutesOfDay}`;
    const found = slotMap.get(key);
    if (found) found.items.push(item);
    else slotMap.set(key, { weekday: item.parts.weekday, minutes: item.parts.minutesOfDay, items: [item] });
  }
  const meetingSlots: MeetingSlot[] = [...slotMap.entries()]
    .map(([key, slot]) => {
      const mins = slot.items.reduce((sum, item) => sum + item.mins, 0);
      return {
        key,
        label: `${DAY_SHORT[slot.weekday]} ${slotLabel(slot.minutes)}`,
        weekday: slot.weekday,
        count: slot.items.length,
        mins,
        sharePct: pct(slot.items.length, meetingCount),
        meetings: slot.items
          .slice()
          .sort((a, b) => b.parts.date.localeCompare(a.parts.date))
          .map((item) => item.ref),
      };
    })
    .sort((a, b) => b.count - a.count || b.mins - a.mins || a.label.localeCompare(b.label));
  const topSlot = meetingSlots.length > 0 ? meetingSlots[0] : null;
  const meetingActiveWeekdays = meetingWeekdays.filter((row) => row.count > 0).length;
  const meetingChartReady = meetingCount >= 3 && meetingActiveWeekdays >= 2;
  let meetingInsight: string;
  if (meetingCount === 0) {
    meetingInsight = `No meetings in the last ${rangeName}.`;
  } else if (meetingTotalMins === 0) {
    meetingInsight = `${meetingCount} ${meetingCount === 1 ? 'meeting' : 'meetings'} in the last ${rangeName}, with no duration set.${meetingBusiest ? ` ${pluralDay(meetingBusiest.name)} are busiest (${meetingBusiest.count} ${meetingBusiest.count === 1 ? 'meeting' : 'meetings'}).` : ''}`;
  } else {
    const parts: string[] = [
      `You spent ${fmtDur(meetingTotalMins)} in ${meetingCount} ${meetingCount === 1 ? 'meeting' : 'meetings'} (average ${fmtDur(meetingAvgMins)}).`,
      meetingBusiest
        ? `${pluralDay(meetingBusiest.name)} are busiest (${fmtDur(meetingBusiest.mins)}).`
        : '',
      topSlot && topSlot.count >= 2
        ? `Most regular slot: ${topSlot.label} (${topSlot.count} of ${meetingCount}).`
        : 'No regular slot repeated yet.',
    ];
    meetingInsight = parts.filter(Boolean).join(' ');
  }

  return {
    rangeDays,
    rangeName,
    rangeStart,
    rangeEnd,
    rangeLabel,
    timeZone,
    coverage: {
      doneLoaded: doneAll.length,
      doneInRange: doneWindow.length,
      openLoaded: openPrepared.length,
      meetingsInRange: meetingCount,
      predictionsLoaded: predictions.length,
      predictionsUsed: predictionUsedIds.size,
      jobsLoaded: jobs.length,
    },
    completed: {
      total: doneWindow.length,
      thisMonth,
      lastMonth,
      monthChangePct,
      weeklyAverage,
      monthlyAverage,
      weeklyBuckets,
      monthlyBuckets,
      activeWeeks,
      chartReady: completedChartReady,
      insight: completedInsight,
    },
    onTime: {
      plannedCount: plannedRows.length,
      onTimeCount: onTimeRows.length,
      slippedCount: slippedRows.length,
      onTimePct,
      slippedPct,
      medianSlipDays,
      maxSlipDays,
      slippedOver3Days: slippedRows.filter((row) => (row.slipDays as number) > 3).length,
      untrackedCount,
      onTimeTasks,
      slippedTasks,
      chartReady: onTimeChartReady,
      insight: onTimeInsight,
    },
    time: {
      breakdown: dimensionRows,
      kindOptions,
      insightByDimension,
      coverageByDimension: dimensionCoverage,
      totalPlannedMins,
      totalMeasuredMins,
      finishedTasks: doneWindow.length,
      filteredTasks: filteredWindow.length,
      estimatedTasks,
      measuredTasks,
      kindFilter: activeKindFilter,
      kindFilterLabel,
    },
    when: {
      weekdays,
      periods,
      busiestWeekday,
      busiestHour,
      byTenAmPct,
      byTenAmCount,
      medianFinishMinutes,
      medianFinishLabel,
      chartReady: whenChartReady,
      insight: whenInsight,
    },
    open: {
      total: openTotal,
      overdue: overduePrepared.length,
      pastPlanned: pastPlannedPrepared.length,
      stuck: stuckPrepared.length,
      medianAgeDays,
      oldestAgeDays,
      ageBuckets: openAgeBuckets,
      oldest: openOldestFirst.slice(0, 8).map((item) => item.ref),
      overdueTasks: overduePrepared.map((item) => item.ref),
      stuckTasks: stuckPrepared.map((item) => item.ref),
      pastPlannedTasks: pastPlannedPrepared.map((item) => item.ref),
      chartReady: openTotal >= 2,
      insight: openInsight,
    },
    meetings: {
      count: meetingCount,
      totalMins: meetingTotalMins,
      avgMins: meetingAvgMins,
      weekdays: meetingWeekdays,
      busiestWeekday: meetingBusiest,
      slots: meetingSlots,
      topSlot,
      chartReady: meetingChartReady,
      insight: meetingInsight,
    },
  };
}
