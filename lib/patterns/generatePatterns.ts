/**
 * Patterns — only the quiet lessons strong enough to change what you do next.
 *
 * Pure and deterministic. Reads finished tasks, meetings and saved pattern
 * actions, then returns a short ranked list of claims. Each claim carries:
 *   - what was noticed, in plain words
 *   - the evidence (count, period, concrete examples)
 *   - what it means for the owner
 *   - one real action that closes the loop
 *
 * Weak, stale, duplicate and trivial signals are dropped here, not on screen.
 * No AI, no counters for show.
 */

export type PatternTask = {
  id: string;
  text: string;
  status: string;
  source?: string | null;
  estimate_mins?: number | null;
  actual_mins?: number | null;
  actual_source?: string | null;
  logged_mins?: number | null;
  created_at?: string | null;
  completed_at?: string | null;
  surface_date?: string | null;
  location_text?: string | null;
  job_id?: string | null;
};

export type PatternMeeting = {
  id: string;
  text: string;
  duration_mins?: number | null;
  start_time?: string | null;
  status?: string | null;
  kind?: string | null;
  location_text?: string | null;
  created_at?: string | null;
};

export type PatternActionRow = {
  id: string;
  user_id?: string;
  pattern_key: string;
  kind: 'duration_rule' | 'weekday_task' | 'dismissed' | string;
  label: string;
  summary: string;
  payload: Record<string, unknown>;
  active?: boolean;
  created_at?: string | null;
};

export type PatternEvidenceExample = {
  id: string;
  label: string;
  date: string | null;
  dateLabel: string;
  meta: string;
};

export type PatternActionKind = 'duration_rule' | 'weekday_task' | 'dismiss';

export type PatternAction = {
  kind: PatternActionKind;
  buttonLabel: string;
  /** Plain sentence that lists exactly what will change on confirm. */
  preview: string;
  payload: Record<string, unknown>;
};

export type PatternCard = {
  id: string;
  kind: 'duration' | 'place' | 'weekday';
  label: string;
  claim: string;
  consequence: string;
  count: number;
  period: string;
  firstSeen: string | null;
  lastSeen: string | null;
  examples: PatternEvidenceExample[];
  action: PatternAction;
  score: number;
  applied: {
    actionId: string;
    kind: string;
    summary: string;
    action: PatternActionRow;
  } | null;
};

export type PatternsArchiveItem = {
  id: string;
  claim: string;
  consequence: string | null;
  action: PatternActionRow;
};

export type GeneratePatternsInput = {
  tasks: PatternTask[];
  meetings?: PatternMeeting[];
  actions?: PatternActionRow[];
  /** ISO clock used for staleness and "next week" dates. */
  now: string;
  timeZone?: string | null;
  /** Work days as JS weekdays (0 Sunday .. 6 Saturday). Default Mon–Fri. */
  workDays?: number[] | null;
};

export type GeneratePatternsResult = {
  patterns: PatternCard[];
  archive: PatternsArchiveItem[];
  waiting: string[];
};

/* ── Thresholds ─────────────────────────────────────────────────── */

export const MIN_DURATION_SAMPLES = 3;
export const MIN_DISTINCT_DAYS = 2;
export const DURATION_MAX_AGE_DAYS = 120;
export const PLACE_MAX_AGE_DAYS = 120;
export const WEEKDAY_MAX_AGE_DAYS = 60;
export const MIN_WEEKDAY_SAMPLES = 4;
export const MIN_WEEKDAY_WEEKS = 2;
export const WEEKDAY_CONCENTRATION = 0.65;
export const DURATION_MIN_RATIO = 0.25;
export const DURATION_MIN_DIFF_MINS = 10;
export const SHOW_LIMIT = 5;

/* ── Small helpers ──────────────────────────────────────────────── */

const DAY_MS = 24 * 60 * 60 * 1000;

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'to', 'of', 'for', 'at', 'in', 'on', 'with', 'up',
  'from', 'by', 'my', 'our', 'new', 'some', 'any', 'get', 'do', 'go', 'out', 'back',
  'off', 'over', 'into', 'about', 'this', 'that', 'it', 'is', 'be', 'me', 'as', 'per',
  'job', 'jobs', 'handle', 'work', 'task', 'tasks', 'thing', 'stuff',
]);

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function fmtMins(mins: number): string {
  const m = Math.max(1, Math.round(mins));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (rest === 0) return `${h}h`;
  if (rest >= 55) return `${h + 1}h`;
  return `${h}h ${rest}m`;
}

function roundToFive(mins: number): number {
  return Math.max(5, Math.round(mins / 5) * 5);
}

function roundToQuarter(mins: number): number {
  return Math.max(15, Math.round(mins / 15) * 15);
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function capitalize(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return value;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function titleCase(value: string): string {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => capitalize(word))
    .join(' ');
}

export function tokenizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .split(/\s+/)
    .map((word) => word.replace(/^['-]+|['-]+$/g, ''))
    .filter((word) => word.length > 1 && !STOPWORDS.has(word));
}

function kindTokens(text: string, places: string[]): Set<string> {
  const placeSet = new Set(places);
  const tokens = tokenizeWords(text).filter(
    (token) => !/^\d+$/.test(token) && !placeSet.has(token)
  );
  return new Set(tokens.length > 0 ? tokens : tokenizeWords(text));
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const token of a) if (b.has(token)) inter += 1;
  return inter / (a.size + b.size - inter);
}

/** First meaningful place word from a location line or "at X" in the text. */
export function placeFrom(text: string, locationText?: string | null): string | null {
  const location = (locationText ?? '').trim();
  if (location) {
    const words = tokenizeWords(location);
    if (words.length > 0) return words[0];
  }
  const match = /\b(?:at|to)\s+([A-Z][a-zA-Z'-]{2,})/.exec(text);
  if (match) {
    const token = match[1].toLowerCase();
    if (!STOPWORDS.has(token)) return token;
  }
  return null;
}

type ZonedParts = { date: string; weekday: number; hour: number; year: number };

function zonedParts(iso: string, timeZone?: string | null): ZonedParts | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  try {
    const tz = timeZone || undefined;
    const dateFmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = dateFmt.formatToParts(date);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    const year = Number(get('year'));
    const month = get('month');
    const day = get('day');
    const weekdayFmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' });
    const weekdayMap: Record<string, number> = {
      Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6,
    };
    const weekday = weekdayMap[weekdayFmt.format(date)] ?? date.getUTCDay();
    const hourFmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour: '2-digit',
      hourCycle: 'h23',
    });
    const hour = Number(hourFmt.format(date));
    return {
      date: `${year}-${month}-${day}`,
      weekday,
      hour: Number.isFinite(hour) ? hour : 0,
      year,
    };
  } catch {
    // Bad time zone string — fall back to UTC arithmetic.
    return {
      date: iso.slice(0, 10),
      weekday: date.getUTCDay(),
      hour: date.getUTCHours(),
      year: date.getUTCFullYear(),
    };
  }
}

function dateLabel(iso: string | null, timeZone?: string | null, nowYear?: number): string {
  if (!iso) return '';
  const parts = zonedParts(iso, timeZone);
  const date = new Date(iso);
  if (!parts || Number.isNaN(date.getTime())) return '';
  const month = new Intl.DateTimeFormat('en-NZ', {
    timeZone: timeZone || undefined,
    month: 'short',
    day: 'numeric',
  }).format(date);
  const showYear = nowYear != null && parts.year !== nowYear;
  return showYear ? `${month} ${parts.year}` : month;
}

function ymdFromDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;
}

function nextWeekdayDate(now: Date, weekday: number): Date {
  const result = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const delta = ((weekday - result.getDay() + 7) % 7) || 7;
  result.setDate(result.getDate() + delta);
  return result;
}

/* ── Grouping kinds of work ─────────────────────────────────────── */

type KindMember = {
  id: string;
  source: 'task' | 'meeting';
  text: string;
  completedAt: string | null;
  durationMins: number | null;
  estimateMins: number | null;
  place: string | null;
  tokens: Set<string>;
};

type KindGroup = {
  key: string;
  tokens: Set<string>;
  members: KindMember[];
  label: string;
};

function groupKinds(members: KindMember[]): KindGroup[] {
  const groups: Array<{ rep: Set<string>; members: KindMember[] }> = [];
  for (const member of members) {
    let best: { rep: Set<string>; members: KindMember[] } | null = null;
    let bestScore = 0;
    for (const group of groups) {
      const score = jaccard(member.tokens, group.rep);
      if (score > bestScore) {
        bestScore = score;
        best = group;
      }
    }
    if (best && bestScore >= 0.45) {
      best.members.push(member);
    } else {
      groups.push({ rep: member.tokens, members: [member] });
    }
  }

  return groups.map((group) => {
    const counts = new Map<string, number>();
    for (const member of group.members) {
      for (const token of member.tokens) {
        counts.set(token, (counts.get(token) ?? 0) + 1);
      }
    }
    // Prefer the order the owner writes the words in, so "price up glazing"
    // reads as "price glazing", not alphabet soup.
    const firstText = group.members[0].text.toLowerCase();
    const order = new Map<string, number>();
    firstText.split(/\s+/).forEach((word, index) => {
      const clean = word.replace(/[^a-z0-9'-]/g, '');
      if (!order.has(clean)) order.set(clean, index);
    });
    const rank = (token: string) => order.get(token) ?? 999;
    const shared = [...counts.entries()]
      .filter(([, count]) => count / group.members.length >= 0.6)
      .sort((a, b) => b[1] - a[1] || rank(a[0]) - rank(b[0]))
      .map(([token]) => token);
    const fallback = [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || rank(a[0]) - rank(b[0]))
      .map(([token]) => token);
    const chosen = (shared.length > 0 ? shared : fallback).slice(0, 2);
    const label = chosen.join(' ') || 'this work';
    return {
      key: chosen.join('-'),
      tokens: new Set(chosen.length > 0 ? chosen : fallback),
      members: group.members,
      label,
    };
  });
}

/* ── Generation ─────────────────────────────────────────────────── */

type Candidate = Omit<PatternCard, 'applied'>;

function buildDurationCandidate(
  group: KindGroup,
  input: { nowMs: number; nowYear: number; timeZone?: string | null }
): { candidate: Candidate | null; waiting?: string } {
  const samples = group.members
    .filter((m) => m.source === 'task' && m.completedAt && m.durationMins != null && m.durationMins > 0)
    .map((m) => ({
      ...m,
      completedAt: m.completedAt as string,
      durationMins: m.durationMins as number,
      parts: zonedParts(m.completedAt as string, input.timeZone),
    }))
    .filter((m) => m.parts != null);
  const days = new Set(samples.map((m) => m.parts!.date));
  if (samples.length < MIN_DURATION_SAMPLES || days.size < MIN_DISTINCT_DAYS) {
    if (samples.length === MIN_DURATION_SAMPLES - 1) {
      return {
        candidate: null,
        waiting: `“${group.label}” has ${samples.length} timed tasks. It needs ${MIN_DURATION_SAMPLES}.`,
      };
    }
    return { candidate: null };
  }

  const newestMs = Math.max(...samples.map((m) => Date.parse(m.completedAt)));
  const ageDays = (input.nowMs - newestMs) / DAY_MS;
  if (!Number.isFinite(ageDays) || ageDays > DURATION_MAX_AGE_DAYS) {
    return { candidate: null };
  }

  const actuals = samples.map((m) => m.durationMins);
  const estimates = samples
    .map((m) => m.estimateMins)
    .filter((m): m is number => typeof m === 'number' && m > 0);
  if (estimates.length < 2) return { candidate: null };

  const medActual = median(actuals);
  const medEstimate = median(estimates);
  const diff = medActual - medEstimate;
  const ratio = Math.abs(diff) / Math.max(medEstimate, 1);
  if (ratio < DURATION_MIN_RATIO || Math.abs(diff) < DURATION_MIN_DIFF_MINS) {
    return { candidate: null };
  }

  const label = capitalize(group.label);
  const offerMins = roundToFive(medActual);
  const sorted = [...samples].sort(
    (a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt)
  );
  const firstSeen = sorted[sorted.length - 1].completedAt;
  const lastSeen = sorted[0].completedAt;
  const examples: PatternEvidenceExample[] = sorted.slice(0, 2).map((m) => ({
    id: m.id,
    label: m.text,
    date: m.completedAt,
    dateLabel: dateLabel(m.completedAt, input.timeZone, input.nowYear),
    meta: `took ${fmtMins(m.durationMins)}${
      m.estimateMins ? ` · planned ${fmtMins(m.estimateMins)}` : ''
    }`,
  }));

  const over = diff > 0;
  const claim = over
    ? `${label} takes about ${fmtMins(medActual)}, not the ${fmtMins(medEstimate)} you usually allow.`
    : `${label} takes about ${fmtMins(medActual)}, less than the ${fmtMins(medEstimate)} you allow.`;
  const consequence = over
    ? `You plan ${fmtMins(medEstimate)} for each one, so days with ${group.label} run about ${fmtMins(diff)} over.`
    : `You plan ${fmtMins(medEstimate)} for each one, so you have about ${fmtMins(Math.abs(diff))} spare.`;

  const recency = 1 - Math.max(0, ageDays) / DURATION_MAX_AGE_DAYS;
  const score = Math.min(samples.length, 8) + Math.min(ratio, 1.5) * 10 + recency * 2;

  return {
    candidate: {
      id: `duration:${group.key}`,
      kind: 'duration',
      label: group.label,
      claim,
      consequence,
      count: samples.length,
      period: `${samples.length} times, ${dateLabel(firstSeen, input.timeZone, input.nowYear)} – ${dateLabel(lastSeen, input.timeZone, input.nowYear)}`,
      firstSeen,
      lastSeen,
      examples,
      action: {
        kind: 'duration_rule',
        buttonLabel: `Use ${fmtMins(offerMins)} for ${group.label}`,
        preview: `Capture will offer ${fmtMins(offerMins)} for tasks like “${examples[0].label}”.`,
        payload: {
          tokens: [...group.tokens],
          mins: offerMins,
          label: group.label,
          claim,
          consequence,
        },
      },
      score,
    },
  };
}

type PlaceSample = {
  id: string;
  source: 'task' | 'meeting';
  text: string;
  when: string;
  durationMins: number;
  estimateMins: number | null;
  parts: ZonedParts;
};

function buildPlaceCandidate(
  place: string,
  samples: PlaceSample[],
  input: { nowMs: number; nowYear: number; timeZone?: string | null; overallMedian: number }
): { candidate: Candidate | null; waiting?: string } {
  const sortedByDate = [...samples].sort((a, b) => Date.parse(b.when) - Date.parse(a.when));
  const days = new Set(sortedByDate.map((s) => s.parts.date));
  if (samples.length < MIN_DURATION_SAMPLES || days.size < MIN_DISTINCT_DAYS) {
    if (samples.length === MIN_DURATION_SAMPLES - 1) {
      return {
        candidate: null,
        waiting: `“${titleCase(place)}” has ${samples.length} visits. It needs ${MIN_DURATION_SAMPLES}.`,
      };
    }
    return { candidate: null };
  }

  const newestMs = Date.parse(sortedByDate[0].when);
  const ageDays = (input.nowMs - newestMs) / DAY_MS;
  if (!Number.isFinite(ageDays) || ageDays > PLACE_MAX_AGE_DAYS) return { candidate: null };

  const durations = samples.map((s) => s.durationMins);
  const medDuration = median(durations);
  const estimates = samples
    .map((s) => s.estimateMins)
    .filter((m): m is number => typeof m === 'number' && m > 0);
  const medEstimate = estimates.length >= 2 ? median(estimates) : null;

  if (medEstimate != null) {
    if (medDuration < medEstimate * 1.35 || medDuration - medEstimate < 30) {
      return { candidate: null };
    }
  } else if (medDuration < Math.max(90, input.overallMedian * 1.5)) {
    return { candidate: null };
  } else if (medDuration < 120) {
    return { candidate: null };
  }

  const placeTitle = titleCase(place);
  const offerMins = roundToQuarter(medDuration);
  const partWord =
    medDuration >= 240
      ? 'half a day'
      : medDuration >= 180
        ? 'a long half day'
        : medDuration >= 120
          ? 'a couple of hours'
          : 'a good chunk of time';

  const claim = `Work at ${placeTitle} takes about ${fmtMins(medDuration)}.`;
  const consequence =
    medEstimate != null
      ? `A ${placeTitle} visit takes ${partWord}, not ${fmtMins(medEstimate)}. Keep the rest of the day clear.`
      : `A ${placeTitle} visit takes ${partWord}. Keep the rest of the day clear.`;

  const examples: PatternEvidenceExample[] = sortedByDate.slice(0, 2).map((s) => ({
    id: s.id,
    label: s.text,
    date: s.when,
    dateLabel: dateLabel(s.when, input.timeZone, input.nowYear),
    meta: s.source === 'meeting' ? `meeting · ${fmtMins(s.durationMins)}` : `took ${fmtMins(s.durationMins)}`,
  }));

  const recency = 1 - Math.max(0, ageDays) / PLACE_MAX_AGE_DAYS;
  const score = Math.min(samples.length, 8) * 1.1 + medDuration / 60 + recency * 2;

  return {
    candidate: {
      id: `place:${place}`,
      kind: 'place',
      label: place,
      claim,
      consequence,
      count: samples.length,
      period: `${samples.length} times, ${dateLabel(sortedByDate[sortedByDate.length - 1].when, input.timeZone, input.nowYear)} – ${dateLabel(sortedByDate[0].when, input.timeZone, input.nowYear)}`,
      firstSeen: sortedByDate[sortedByDate.length - 1].when,
      lastSeen: sortedByDate[0].when,
      examples,
      action: {
        kind: 'duration_rule',
        buttonLabel: `Use ${fmtMins(offerMins)} for ${placeTitle}`,
        preview: `Capture will offer ${fmtMins(offerMins)} for tasks that mention ${placeTitle}.`,
        payload: {
          tokens: [place],
          mins: offerMins,
          label: placeTitle,
          claim,
          consequence,
        },
      },
      score,
    },
  };
}

function periodWordFor(hour: number): string {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
}

function buildWeekdayCandidate(
  group: KindGroup,
  allDone: Array<{ parts: ZonedParts }>,
  input: { nowMs: number; nowYear: number; timeZone?: string | null; nowDate: Date; workDays: number[] }
): { candidate: Candidate | null; waiting?: string } {
  const samples = group.members
    .filter((m) => m.source === 'task' && m.completedAt && m.durationMins != null && m.durationMins > 0)
    .map((m) => ({
      member: m,
      parts: zonedParts(m.completedAt as string, input.timeZone),
    }))
    .filter((s): s is { member: KindMember; parts: ZonedParts } => s.parts != null);
  if (samples.length < MIN_WEEKDAY_SAMPLES) {
    if (samples.length === MIN_WEEKDAY_SAMPLES - 1) {
      return {
        candidate: null,
        waiting: `“${group.label}” has ${samples.length} finished tasks. It needs ${MIN_WEEKDAY_SAMPLES} to read a weekly rhythm.`,
      };
    }
    return { candidate: null };
  }

  const newestMs = Math.max(...samples.map((s) => Date.parse(s.member.completedAt as string)));
  const ageDays = (input.nowMs - newestMs) / DAY_MS;
  if (!Number.isFinite(ageDays) || ageDays > WEEKDAY_MAX_AGE_DAYS) return { candidate: null };

  // One sample per local day so a burst in one afternoon cannot fake a routine.
  const byDay = new Map<string, { weekday: number; hour: number; sample: typeof samples[number] }>();
  for (const sample of samples) {
    const dayKey = sample.parts.date;
    if (!byDay.has(dayKey)) {
      byDay.set(dayKey, { weekday: sample.parts.weekday, hour: sample.parts.hour, sample });
    }
  }
  const daySamples = [...byDay.values()];
  const weeks = new Set(daySamples.map((s) => {
    const date = new Date(`${s.sample.parts.date}T00:00:00.000Z`);
    const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
    return `${date.getUTCFullYear()}-${Math.floor((date.getTime() - yearStart.getTime()) / (7 * DAY_MS))}`;
  }));
  if (daySamples.length < MIN_WEEKDAY_SAMPLES || weeks.size < MIN_WEEKDAY_WEEKS) {
    if (daySamples.length >= MIN_WEEKDAY_SAMPLES) {
      return {
        candidate: null,
        waiting: `“${group.label}” has ${daySamples.length} finished tasks, all in one week. It needs ${MIN_WEEKDAY_WEEKS} weeks.`,
      };
    }
    return { candidate: null };
  }

  const counts = new Map<number, number>();
  for (const day of daySamples) counts.set(day.weekday, (counts.get(day.weekday) ?? 0) + 1);
  const [dominantDay, dominantCount] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  const concentration = dominantCount / daySamples.length;
  if (concentration < WEEKDAY_CONCENTRATION) return { candidate: null };

  const dominantTimes = daySamples.filter((d) => d.weekday === dominantDay);
  const periodCounts = new Map<string, number>();
  for (const day of dominantTimes) {
    const word = periodWordFor(day.hour);
    periodCounts.set(word, (periodCounts.get(word) ?? 0) + 1);
  }
  const [dominantPeriod, periodCount] = [...periodCounts.entries()].sort((a, b) => b[1] - a[1])[0];
  const period = periodCount / dominantTimes.length >= 0.7 ? dominantPeriod : null;
  const dayName = DAY_NAMES[dominantDay];
  const label = group.label;

  const claim = period
    ? `You usually do ${label} on ${dayName} ${period}.`
    : `You usually do ${label} on ${dayName}s.`;
  const consequence = `${capitalize(dayName)}s carry ${dominantCount} of your ${daySamples.length} ${label} sessions, so ${dayName}s run heavy.`;

  // Move the routine to the work day with the least finished work.
  const doneByWeekday = new Map<number, number>();
  for (const row of allDone) {
    doneByWeekday.set(row.parts.weekday, (doneByWeekday.get(row.parts.weekday) ?? 0) + 1);
  }
  const workDays = input.workDays.length > 0 ? input.workDays : [1, 2, 3, 4, 5];
  const candidates = workDays.filter((day) => day !== dominantDay);
  const targetDay = (candidates.length > 0 ? candidates : workDays)
    .map((day) => ({ day, load: doneByWeekday.get(day) ?? 0 }))
    .sort((a, b) => a.load - b.load || a.day - b.day)[0].day;
  const targetDate = nextWeekdayDate(input.nowDate, targetDay);
  const targetYmd = ymdFromDate(targetDate);
  const targetLabel = `${DAY_NAMES[targetDay]} ${targetDate.toLocaleDateString('en-NZ', { day: 'numeric', month: 'short' })}`;

  const durations = samples.map((s) => s.member.durationMins as number);
  const blockMins = roundToQuarter(median(durations) || 60);
  const taskText = `Plan ${label}`;

  const newestFirst = [...daySamples].sort((a, b) =>
    Date.parse(b.sample.member.completedAt as string) - Date.parse(a.sample.member.completedAt as string)
  );
  const examples: PatternEvidenceExample[] = newestFirst.slice(0, 2).map((day) => ({
    id: day.sample.member.id,
    label: day.sample.member.text,
    date: day.sample.member.completedAt ?? null,
    dateLabel: dateLabel(day.sample.member.completedAt ?? null, input.timeZone, input.nowYear),
    meta: `${DAY_NAMES[day.weekday]} ${periodWordFor(day.hour)} · ${fmtMins(day.sample.member.durationMins as number)}`,
  }));

  const recency = 1 - Math.max(0, ageDays) / WEEKDAY_MAX_AGE_DAYS;
  const score = concentration * 6 + Math.min(daySamples.length, 8) * 0.8 + recency;

  return {
    candidate: {
      id: `weekday:${group.key}`,
      kind: 'weekday',
      label,
      claim,
      consequence,
      count: daySamples.length,
      period: `${daySamples.length} times over ${weeks.size} weeks, ${
        dateLabel(newestFirst[newestFirst.length - 1].sample.member.completedAt ?? null, input.timeZone, input.nowYear)
      } – ${dateLabel(newestFirst[0].sample.member.completedAt ?? null, input.timeZone, input.nowYear)}`,
      firstSeen: newestFirst[newestFirst.length - 1].sample.member.completedAt ?? null,
      lastSeen: newestFirst[0].sample.member.completedAt ?? null,
      examples,
      action: {
        kind: 'weekday_task',
        buttonLabel: `Plan ${label} for ${DAY_NAMES[targetDay]}`,
        preview: `Adds the task “${taskText}” to ${targetLabel}, ${fmtMins(blockMins)}.`,
        payload: {
          text: taskText,
          date: targetYmd,
          mins: blockMins,
          label,
          claim,
          consequence,
        },
      },
      score,
    },
  };
}

function ensureUnique(candidates: Candidate[]): Candidate[] {
  const byId = new Map<string, Candidate>();
  for (const candidate of candidates) {
    const existing = byId.get(candidate.id);
    if (!existing || candidate.score > existing.score) byId.set(candidate.id, candidate);
  }
  return [...byId.values()];
}

function dedupeLabels(candidates: Candidate[]): Candidate[] {
  const sorted = [...candidates].sort((a, b) => b.score - a.score);
  const seen = new Map<string, Candidate>();
  for (const candidate of sorted) {
    const key = `${candidate.kind === 'place' ? 'place' : candidate.kind}:${candidate.label.toLowerCase()}`;
    const existing = seen.get(key);
    if (existing && existing.score >= candidate.score) continue;
    seen.set(key, candidate);
  }
  return [...seen.values()];
}

export function generatePatterns(input: GeneratePatternsInput): GeneratePatternsResult {
  const nowMs = Date.parse(input.now);
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const nowDate = new Date(safeNow);
  const nowYear = nowDate.getUTCFullYear();
  const timeZone = input.timeZone ?? null;
  const actions = (input.actions ?? []).filter((row) => row.active !== false);
  const activeByKey = new Map(actions.map((row) => [row.pattern_key, row]));
  const dismissedByKey = new Map(
    actions.filter((row) => row.kind === 'dismissed').map((row) => [row.pattern_key, row])
  );
  const ruleRows = actions.filter((row) => row.kind === 'duration_rule' || row.kind === 'weekday_task');

  const doneTasks = (input.tasks ?? []).filter(
    (task) =>
      task.status === 'done' &&
      task.completed_at != null &&
      Number.isFinite(Date.parse(task.completed_at))
  );

  // Build kind members from tasks (timed) and meetings (always carry a duration).
  const kindMembers: KindMember[] = [];
  const placeSamples = new Map<string, PlaceSample[]>();
  const allDurations: number[] = [];
  const allDoneParts: Array<{ parts: ZonedParts }> = [];

  for (const task of doneTasks) {
    const parts = zonedParts(task.completed_at as string, timeZone);
    if (!parts) continue;
    allDoneParts.push({ parts });
    const duration =
      task.actual_source === 'lifecycle'
        ? null
        : typeof task.actual_mins === 'number' && task.actual_mins >= 1
          ? task.actual_mins
          : typeof task.logged_mins === 'number' && task.logged_mins >= 1
            ? task.logged_mins
            : null;
    const place = placeFrom(task.text, task.location_text);
    const estimate =
      typeof task.estimate_mins === 'number' && task.estimate_mins > 0 ? task.estimate_mins : null;
    const member: KindMember = {
      id: task.id,
      source: 'task',
      text: task.text,
      completedAt: task.completed_at ?? null,
      durationMins: duration,
      estimateMins: estimate,
      place,
      tokens: kindTokens(task.text, place ? [place] : []),
    };
    if (duration != null) {
      kindMembers.push(member);
      allDurations.push(duration);
    }
    if (place && duration != null) {
      const list = placeSamples.get(place) ?? [];
      list.push({
        id: task.id,
        source: 'task',
        text: task.text,
        when: task.completed_at as string,
        durationMins: duration,
        estimateMins: estimate,
        parts,
      });
      placeSamples.set(place, list);
    }
  }

  for (const meeting of input.meetings ?? []) {
    if (meeting.status === 'cancelled' || meeting.status === 'no_show') continue;
    const when =
      meeting.start_time && meeting.start_time.includes('T')
        ? meeting.start_time
        : meeting.start_time && /^\d{2}:\d{2}/.test(meeting.start_time) && meeting.created_at
          ? meeting.created_at
          : meeting.created_at ?? null;
    if (!when) continue;
    const parts = zonedParts(when, timeZone);
    if (!parts) continue;
    const duration =
      typeof meeting.duration_mins === 'number' && meeting.duration_mins > 0
        ? meeting.duration_mins
        : null;
    const place = placeFrom(meeting.text, meeting.location_text);
    if (!place || duration == null) continue;
    const list = placeSamples.get(place) ?? [];
    list.push({
      id: meeting.id,
      source: 'meeting',
      text: meeting.text,
      when,
      durationMins: duration,
      estimateMins: null,
      parts,
    });
    placeSamples.set(place, list);
  }

  const groups = groupKinds(kindMembers);
  const candidates: Candidate[] = [];
  const waiting: string[] = [];
  const overallMedian = median(allDurations);

  for (const group of groups) {
    const durationResult = buildDurationCandidate(group, { nowMs: safeNow, nowYear, timeZone });
    if (durationResult.candidate) candidates.push(durationResult.candidate);
    else if (durationResult.waiting) waiting.push(durationResult.waiting);

    const weekdayResult = buildWeekdayCandidate(group, allDoneParts, {
      nowMs: safeNow,
      nowYear,
      timeZone,
      nowDate,
      workDays: input.workDays && input.workDays.length > 0 ? input.workDays : [1, 2, 3, 4, 5],
    });
    if (weekdayResult.candidate) candidates.push(weekdayResult.candidate);
    else if (weekdayResult.waiting) waiting.push(weekdayResult.waiting);
  }

  for (const [place, samples] of placeSamples.entries()) {
    const placeResult = buildPlaceCandidate(place, samples, {
      nowMs: safeNow,
      nowYear,
      timeZone,
      overallMedian,
    });
    if (placeResult.candidate) candidates.push(placeResult.candidate);
    else if (placeResult.waiting) waiting.push(placeResult.waiting);
  }

  const unique = dedupeLabels(ensureUnique(candidates));
  const activeCandidates = unique.filter((candidate) => !dismissedByKey.has(candidate.id));
  const appliedIds = new Set(ruleRows.map((row) => row.pattern_key));

  const toCard = (candidate: Candidate): PatternCard => {
    const row = activeByKey.get(candidate.id);
    const applied =
      row && (row.kind === 'duration_rule' || row.kind === 'weekday_task')
        ? { actionId: row.id, kind: row.kind, summary: row.summary, action: row }
        : null;
    return { ...candidate, applied };
  };

  const ranked = activeCandidates.sort((a, b) => b.score - a.score);
  const top = ranked.slice(0, SHOW_LIMIT);
  for (const candidate of ranked.slice(SHOW_LIMIT)) {
    if (appliedIds.has(candidate.id)) top.push(candidate);
  }

  const patterns = top.map(toCard);

  // Quiet archive: dismissed patterns, plus applied ones that no longer qualify.
  const archive: PatternsArchiveItem[] = [];
  for (const [key, row] of dismissedByKey.entries()) {
    const candidate = unique.find((item) => item.id === key);
    archive.push({
      id: key,
      claim:
        candidate?.claim ??
        (typeof row.payload.claim === 'string' ? row.payload.claim : row.summary || row.label),
      consequence:
        candidate?.consequence ??
        (typeof row.payload.consequence === 'string' ? row.payload.consequence : null),
      action: row,
    });
  }
  const shownIds = new Set(patterns.map((p) => p.id));
  for (const row of ruleRows) {
    if (shownIds.has(row.pattern_key)) continue;
    archive.push({
      id: row.pattern_key,
      claim: typeof row.payload.claim === 'string' ? row.payload.claim : row.summary || row.label,
      consequence: typeof row.payload.consequence === 'string' ? row.payload.consequence : null,
      action: row,
    });
  }

  return {
    patterns,
    archive,
    waiting: waiting.slice(0, 3),
  };
}

/* ── Standing duration rules (applied at capture) ──────────────── */

export type DurationRule = {
  id: string;
  label: string;
  tokens: string[];
  mins: number;
};

export function durationRulesFromActions(actions: PatternActionRow[]): DurationRule[] {
  return actions
    .filter((row) => row.active !== false && row.kind === 'duration_rule')
    .map((row) => {
      const tokens = Array.isArray(row.payload.tokens)
        ? (row.payload.tokens as unknown[]).filter((t): t is string => typeof t === 'string')
        : [];
      const mins = typeof row.payload.mins === 'number' ? row.payload.mins : 0;
      return { id: row.id, label: row.label, tokens, mins };
    })
    .filter((rule) => rule.tokens.length > 0 && rule.mins > 0);
}

export function matchDurationRule(
  text: string,
  locationText: string | null | undefined,
  rules: DurationRule[] | null | undefined
): DurationRule | null {
  if (!rules || rules.length === 0) return null;
  const haystack = new Set(tokenizeWords(`${text} ${locationText ?? ''}`));
  if (haystack.size === 0) return null;
  let best: DurationRule | null = null;
  let bestScore = 0;
  for (const rule of rules) {
    const hits = rule.tokens.filter((token) => haystack.has(token)).length;
    const score = hits / rule.tokens.length;
    if (score >= 0.6 && hits > 0 && score > bestScore) {
      best = rule;
      bestScore = score;
    }
  }
  return best;
}
