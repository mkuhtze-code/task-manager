/**
 * Patterns — only the quiet lessons strong enough to change what you do next.
 *
 * Pure and deterministic. Reads finished tasks, meetings, jobs, prediction
 * history and saved pattern actions, then returns a short ranked list of claims.
 *
 * Most finished tasks are NOT timed: `actual_mins` stays null unless a timer or
 * clock time was recorded. So the generator reads the fields every completed
 * task has — when it was added, when it was ticked off, the day it was planned
 * for, its estimate, its job, place and wording — plus meetings and prediction
 * history. Timed minutes are used when they are real, and never invented.
 *
 * Each claim carries:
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
  started_at?: string | null;
  completed_at?: string | null;
  surface_date?: string | null;
  due_date?: string | null;
  intended_time?: string | null;
  location_text?: string | null;
  job_id?: string | null;
  info?: string | null;
};

export type PatternMeeting = {
  id: string;
  text: string;
  duration_mins?: number | null;
  start_time?: string | null;
  planned_date?: string | null;
  status?: string | null;
  kind?: string | null;
  location_text?: string | null;
  job_id?: string | null;
  created_at?: string | null;
};

export type PatternJob = {
  id: string;
  name?: string | null;
  client?: string | null;
  location_text?: string | null;
};

export type PatternPrediction = {
  id?: string;
  task_text?: string | null;
  cluster_label?: string | null;
  estimated_mins?: number | null;
  suggested_mins?: number | null;
  actual_mins?: number | null;
  actual_source?: string | null;
  logged_at?: string | null;
  completed_at?: string | null;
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

export type PatternKind =
  | 'duration'
  | 'place'
  | 'weekday'
  | 'timeofday'
  | 'carry'
  | 'meeting';

export type PatternCard = {
  id: string;
  kind: PatternKind;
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
  jobs?: PatternJob[];
  predictions?: PatternPrediction[];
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
export const MIN_SPAN_SAMPLES = 4;
export const DURATION_MAX_AGE_DAYS = 180;
export const SPAN_MAX_AGE_DAYS = 180;
export const PLACE_MAX_AGE_DAYS = 365;
export const WEEKDAY_MAX_AGE_DAYS = 180;
export const CARRY_MAX_AGE_DAYS = 365;
export const MEETING_MAX_AGE_DAYS = 365;
export const MIN_WEEKDAY_SAMPLES = 4;
export const MIN_WEEKDAY_WEEKS = 2;
export const WEEKDAY_CONCENTRATION = 0.65;
export const TIME_OF_DAY_MIN_SAMPLES = 6;
export const TIME_OF_DAY_CONCENTRATION = 0.7;
export const CARRY_MIN_SAMPLES = 4;
export const CARRY_CONCENTRATION = 0.65;
export const MEETING_MIN_SAMPLES = 4;
export const MEETING_CONCENTRATION = 0.65;
export const DURATION_MIN_RATIO = 0.25;
export const DURATION_MIN_DIFF_MINS = 10;
export const SPAN_MIN_RATIO = 0.5;
export const SPAN_MIN_DIFF_MINS = 15;
export const SHOW_LIMIT = 5;

/* ── Small helpers ──────────────────────────────────────────────── */

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'to', 'of', 'for', 'at', 'in', 'on', 'with', 'up',
  'from', 'by', 'my', 'our', 'new', 'some', 'any', 'get', 'do', 'go', 'out', 'back',
  'off', 'over', 'into', 'about', 'this', 'that', 'it', 'is', 'be', 'me', 'as', 'per',
  'job', 'jobs', 'handle', 'work', 'task', 'tasks', 'thing', 'stuff', 'then', 'when',
]);

/** Words that never form a place or client name on their own. */
const ENTITY_STOPWORDS = new Set([
  ...STOPWORDS,
  'home', 'office', 'here', 'there', 'today', 'tomorrow', 'yesterday', 'morning',
  'afternoon', 'evening', 'night', 'am', 'pm', 'him', 'her', 'them', 'us', 'you',
  'your', 'his', 'their', 'client', 'customer', 'builder', 'plumber', 'electrician',
  'roofer', 'address', 'road', 'street', 'avenue', 'lane', 'drive', 'close', 'way',
]);

/** Common work verbs/nouns that mark a phrase as work, not a place. */
const WORK_WORDS = new Set([
  'check', 'quote', 'call', 'visit', 'order', 'chase', 'price', 'draft', 'send',
  'pay', 'email', 'book', 'fix', 'clean', 'measure', 'site', 'invoice', 'material',
  'follow', 'plan', 'write', 'load', 'collect', 'drop', 'pick', 'deliver', 'paint',
  'build', 'install', 'repair', 'replace', 'survey', 'inspect', 'warranty', 'claim',
  'photo', 'note', 'meeting', 'review', 'handover', 'snag', 'patch', 'seal', 'strip',
  'scaffold', 'roof', 'roofing', 'gutter', 'guttering', 'spouting', 'flash', 'flashing',
  'timer', 'reminder', 'update', 'finish', 'complete', 'start', 'return', 'supplier',
  'quote', 'estimate', 'schedule', 'confirm', 'chase', 'reply', 'forward', 'file',
]);

const STEMS: Record<string, string> = {
  quotes: 'quote', quoting: 'quote', quoted: 'quote',
  prices: 'price', pricing: 'price', priced: 'price',
  invoices: 'invoice', invoicing: 'invoice', invoiced: 'invoice',
  visits: 'visit', visiting: 'visit', visited: 'visit',
  estimates: 'estimate', estimating: 'estimate', estimated: 'estimate',
  orders: 'order', ordering: 'order', ordered: 'order',
  calls: 'call', calling: 'call', called: 'call',
  plans: 'plan', planning: 'plan', planned: 'plan',
  checks: 'check', checking: 'check', checked: 'check',
  photos: 'photo', photograph: 'photo', photographs: 'photo',
  measures: 'measure', measuring: 'measure', measurement: 'measure', measurements: 'measure',
  surveys: 'survey', surveying: 'survey', surveyed: 'survey',
  inspections: 'inspection', inspecting: 'inspection', inspected: 'inspection',
  inspect: 'inspection',
  fixes: 'fix', fixing: 'fix', fixed: 'fix',
  cleans: 'clean', cleaning: 'clean', cleaned: 'clean',
  pays: 'pay', paying: 'pay', paid: 'pay', payments: 'payment',
  delivers: 'deliver', delivered: 'deliver', deliveries: 'delivery',
  collects: 'collect', collected: 'collect', collection: 'collection', pickups: 'pickup',
  chasing: 'chase', chased: 'chase', shopping: 'shop',
  followup: 'follow', 'follow-up': 'follow', 'follow-ups': 'follow',
  builders: 'builder', plumbers: 'plumber', clients: 'client', customers: 'customer',
  meetings: 'meeting', reviews: 'review', reviewed: 'review',
};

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

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

export function capitalize(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return value;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

export function titleCase(value: string): string {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => capitalize(word))
    .join(' ');
}

export function stemWord(word: string): string {
  const mapped = STEMS[word];
  if (mapped) return mapped;
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) {
    return word.slice(0, -1);
  }
  return word;
}

export function tokenizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .map((word) => stemWord(word))
    .filter((word) => word.length > 1 && !STOPWORDS.has(word) && !/^\d+$/.test(word));
}

export function rawWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const token of a) if (b.has(token)) inter += 1;
  return inter / (a.size + b.size - inter);
}

function containsSequence(haystack: string[], needle: string[]): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false;
  for (let i = 0; i <= haystack.length - needle.length; i += 1) {
    let match = true;
    for (let j = 0; j < needle.length; j += 1) {
      if (haystack[i + j] !== needle[j]) {
        match = false;
        break;
      }
    }
    if (match) return true;
  }
  return false;
}

/** First meaningful place word from a location line or "at X" in the text. */
export function placeFrom(text: string, locationText?: string | null): string | null {
  const location = (locationText ?? '').trim();
  if (location) {
    const phrase = normalizePhrase(location.split(',')[0] ?? location);
    if (phrase) return phrase.key;
  }
  const match = /\b(?:at|to|near)\s+([A-Za-z][A-Za-z'-]{2,})/.exec(text);
  if (match) {
    const token = stemWord(match[1].toLowerCase());
    if (!STOPWORDS.has(token) && !ENTITY_STOPWORDS.has(token)) return token;
  }
  return null;
}

export type Phrase = { key: string; tokens: string[] };

export function normalizePhrase(text: string): Phrase | null {
  const words = rawWords(text)
    .map((word) => stemWord(word))
    .filter(
      (word) =>
        word.length > 1 &&
        !ENTITY_STOPWORDS.has(word) &&
        !WORK_WORDS.has(word) &&
        !/^\d+$/.test(word)
    )
    .slice(0, 3);
  if (words.length === 0) return null;
  return { key: words.join(' '), tokens: words };
}

export function normalizeClient(text: string): Phrase | null {
  const words = rawWords(text)
    .map((word) => stemWord(word))
    .filter(
      (word) =>
        word.length > 1 &&
        !ENTITY_STOPWORDS.has(word) &&
        !WORK_WORDS.has(word) &&
        !/^\d+$/.test(word)
    )
    .slice(0, 3);
  if (words.length === 0) return null;
  return { key: words.join(' '), tokens: words };
}

export type ZonedParts = { date: string; weekday: number; hour: number; minute: number; year: number; minutesOfDay: number };

export function zonedParts(iso: string, timeZone?: string | null): ZonedParts | null {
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
    const timeFmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    const timeParts = timeFmt.formatToParts(date);
    const hourPart = timeParts.find((p) => p.type === 'hour')?.value ?? '';
    const minutePart = timeParts.find((p) => p.type === 'minute')?.value ?? '';
    const hour = Number.isFinite(Number(hourPart)) ? Number(hourPart) : 0;
    const minute = Number.isFinite(Number(minutePart)) ? Number(minutePart) : 0;
    return {
      date: `${year}-${month}-${day}`,
      weekday,
      hour,
      minute,
      year,
      minutesOfDay: hour * 60 + minute,
    };
  } catch {
    // Bad time zone string — fall back to UTC arithmetic.
    return {
      date: iso.slice(0, 10),
      weekday: date.getUTCDay(),
      hour: date.getUTCHours(),
      minute: date.getUTCMinutes(),
      year: date.getUTCFullYear(),
      minutesOfDay: date.getUTCHours() * 60 + date.getUTCMinutes(),
    };
  }
}

export function dateLabel(iso: string | null, timeZone?: string | null, nowYear?: number): string {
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

export function daysBetween(laterYmd: string, earlierYmd: string): number | null {
  const later = Date.parse(`${laterYmd}T00:00:00.000Z`);
  const earlier = Date.parse(`${earlierYmd}T00:00:00.000Z`);
  if (!Number.isFinite(later) || !Number.isFinite(earlier)) return null;
  return Math.round((later - earlier) / DAY_MS);
}

function weekKeyOf(dateYmd: string): string {
  const date = new Date(`${dateYmd}T00:00:00.000Z`);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  return `${date.getUTCFullYear()}-${Math.floor((date.getTime() - yearStart.getTime()) / (7 * DAY_MS))}`;
}

function periodWordFor(hour: number): string {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
}

export function slotLabel(minutesOfDay: number): string {
  const hour = Math.floor(minutesOfDay / 60);
  const minute = minutesOfDay % 60;
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  const suffix = hour < 12 ? 'am' : 'pm';
  return minute === 0 ? `${displayHour}${suffix}` : `${displayHour}:${String(minute).padStart(2, '0')}${suffix}`;
}

export function clockLabel(minutesOfDay: number): string {
  const hour = Math.floor(minutesOfDay / 60);
  const minute = minutesOfDay % 60;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/* ── Entity recognition (places, clients) ───────────────────────── */

export type EntityDictionaries = {
  places: Map<string, Phrase>;
  clients: Map<string, Phrase>;
  placeAlias: Map<string, string>;
  clientAlias: Map<string, string>;
  placeTokens: Set<string>;
  clientTokens: Set<string>;
};

export type RawEntitySource = {
  id: string;
  text: string;
  location_text?: string | null;
  job_id?: string | null;
  isMeeting?: boolean;
};

function addPhrase(
  map: Map<string, Phrase & { count: number }>,
  phrase: Phrase | null,
  seen: Set<string>,
  id: string
) {
  if (!phrase) return;
  const existing = map.get(phrase.key);
  if (existing) {
    if (!seen.has(id)) {
      existing.count += 1;
      seen.add(id);
    }
  } else {
    map.set(phrase.key, { ...phrase, count: 1 });
    seen.add(id);
  }
}

function mergeAliasMap(
  phrases: Map<string, Phrase & { count: number }>,
  ids: Map<string, Set<string>>
): Map<string, string> {
  const entries = [...phrases.values()];
  const alias = new Map<string, string>();
  for (let i = 0; i < entries.length; i += 1) {
    const a = entries[i];
    for (let j = 0; j < entries.length; j += 1) {
      if (i === j) continue;
      const b = entries[j];
      if (b.tokens.length <= a.tokens.length) continue;
      if (!a.tokens.every((token) => b.tokens.includes(token))) continue;
      const aCount = ids.get(a.key)?.size ?? 0;
      const bCount = ids.get(b.key)?.size ?? 0;
      // A place inside a longer explicit place ("Bramble" in "Bramble Close")
      // folds into the longer name when the longer one is real evidence, not
      // a one-off title phrase.
      if (bCount >= 1 && (aCount >= 2 || bCount >= 2)) {
        alias.set(a.key, b.key);
      }
    }
  }
  return alias;
}

function canonicalKey(key: string, alias: Map<string, string>): string {
  let current = key;
  const seen = new Set<string>();
  while (alias.has(current) && !seen.has(current)) {
    seen.add(current);
    current = alias.get(current) as string;
  }
  return current;
}

export function buildEntityDictionaries(
  sources: RawEntitySource[],
  jobs: PatternJob[]
): EntityDictionaries {
  const placePhrases = new Map<string, Phrase & { count: number }>();
  const clientPhrases = new Map<string, Phrase & { count: number }>();
  const placeIds = new Map<string, Set<string>>();
  const clientIds = new Map<string, Set<string>>();
  const track = (map: Map<string, Set<string>>, key: string, id: string) => {
    const set = map.get(key) ?? new Set<string>();
    set.add(id);
    map.set(key, set);
  };

  // 1. Explicit locations on tasks, meetings and jobs.
  for (const job of jobs) {
    if (job.location_text) {
      const phrase = normalizePhrase(String(job.location_text).split(',')[0] ?? '');
      if (phrase) {
        addPhrase(placePhrases, phrase, new Set(), `job:${job.id}`);
        track(placeIds, phrase.key, `job:${job.id}`);
      }
    }
    if (job.client) {
      const phrase = normalizeClient(String(job.client));
      if (phrase) {
        addPhrase(clientPhrases, phrase, new Set(), `job:${job.id}`);
        track(clientIds, phrase.key, `job:${job.id}`);
      }
    }
  }
  for (const source of sources) {
    if (!source.location_text) continue;
    const phrase = normalizePhrase(String(source.location_text).split(',')[0] ?? '');
    if (phrase) {
      addPhrase(placePhrases, phrase, new Set(), source.id);
      track(placeIds, phrase.key, source.id);
    }
  }

  // 2. Phrases in the task wording: "at/to/near X", "for X", and proper
  //    noun runs. "Herald Island site visit" yields "herald island".
  const forWords = new Map<string, { phrase: Phrase; ids: Set<string> }>();
  for (const source of sources) {
    const raw = source.text;
    const atToNear = /\b(?:at|to|near)\s+([A-Za-z][A-Za-z'-]{1,}(?:\s+[A-Za-z][A-Za-z'-]{1,})?)/gi;
    let match: RegExpExecArray | null;
    while ((match = atToNear.exec(raw)) !== null) {
      const firstWord = rawWords(match[1])[0] ?? '';
      if (!firstWord || ENTITY_STOPWORDS.has(stemWord(firstWord)) || WORK_WORDS.has(stemWord(firstWord))) {
        continue;
      }
      const phrase = normalizePhrase(match[1]);
      if (phrase) {
        addPhrase(placePhrases, phrase, new Set(), source.id);
        track(placeIds, phrase.key, source.id);
      }
    }
    const proper = /\b([A-Z][a-zA-Z'-]+(?:\s+[A-Z][a-zA-Z'-]+)+)\b/g;
    while ((match = proper.exec(raw)) !== null) {
      const phrase = normalizePhrase(match[1]);
      if (phrase && phrase.tokens.length >= 2) {
        addPhrase(placePhrases, phrase, new Set(), source.id);
        track(placeIds, phrase.key, source.id);
      }
    }
    const forMatch = /\bfor\s+([A-Za-z][A-Za-z'-]{2,})/gi;
    while ((match = forMatch.exec(raw)) !== null) {
      const phrase = normalizeClient(match[1]);
      if (!phrase) continue;
      const existing = forWords.get(phrase.key) ?? { phrase, ids: new Set<string>() };
      existing.ids.add(source.id);
      forWords.set(phrase.key, existing);
    }
  }
  for (const item of forWords.values()) {
    if (item.ids.size >= 2) {
      addPhrase(clientPhrases, item.phrase, new Set(item.ids), [...item.ids][0]);
      for (const id of item.ids) track(clientIds, item.phrase.key, id);
    }
  }

  // 3. Repeated two-word names that are not work words ("herald island").
  const bigramCounts = new Map<string, { phrase: Phrase; ids: Set<string> }>();
  for (const source of sources) {
    const words = rawWords(source.text);
    for (let i = 0; i < words.length - 1; i += 1) {
      const a = stemWord(words[i]);
      const b = stemWord(words[i + 1]);
      if (a.length < 3 || b.length < 3) continue;
      if (/^\d+$/.test(a) || /^\d+$/.test(b)) continue;
      if (ENTITY_STOPWORDS.has(a) || ENTITY_STOPWORDS.has(b)) continue;
      if (WORK_WORDS.has(a) || WORK_WORDS.has(b)) continue;
      const phrase: Phrase = { key: `${a} ${b}`, tokens: [a, b] };
      const existing = bigramCounts.get(phrase.key) ?? { phrase, ids: new Set<string>() };
      existing.ids.add(source.id);
      bigramCounts.set(phrase.key, existing);
    }
  }
  for (const item of bigramCounts.values()) {
    if (item.ids.size >= 2) {
      addPhrase(placePhrases, item.phrase, new Set(item.ids), [...item.ids][0]);
      for (const id of item.ids) track(placeIds, item.phrase.key, id);
    }
  }

  // 4. Near-duplicates merge into the fuller name when both are real.
  const placeAlias = mergeAliasMap(placePhrases, placeIds);
  const clientAlias = mergeAliasMap(clientPhrases, clientIds);
  const places = new Map<string, Phrase>();
  for (const [key, phrase] of placePhrases.entries()) {
    const canonical = canonicalKey(key, placeAlias);
    const canonicalPhrase = placePhrases.get(canonical);
    places.set(canonical, canonicalPhrase ? { key: canonical, tokens: [...canonicalPhrase.tokens] } : { ...phrase, key: canonical });
  }
  const clients = new Map<string, Phrase>();
  for (const [key, phrase] of clientPhrases.entries()) {
    const canonical = canonicalKey(key, clientAlias);
    const canonicalPhrase = clientPhrases.get(canonical);
    clients.set(canonical, canonicalPhrase ? { key: canonical, tokens: [...canonicalPhrase.tokens] } : { ...phrase, key: canonical });
  }

  const tokenSet = (map: Map<string, Phrase>) => {
    const set = new Set<string>();
    for (const phrase of map.values()) for (const token of phrase.tokens) set.add(token);
    return set;
  };

  return {
    places,
    clients,
    placeAlias,
    clientAlias,
    placeTokens: tokenSet(places),
    clientTokens: tokenSet(clients),
  };
}

function findPhraseInTokens(
  tokens: string[],
  phrases: Map<string, Phrase>,
  alias: Map<string, string>
): Phrase | null {
  let best: Phrase | null = null;
  for (const phrase of phrases.values()) {
    if (!containsSequence(tokens, phrase.tokens)) continue;
    if (!best || phrase.tokens.length > best.tokens.length) best = phrase;
  }
  if (!best) return null;
  const canonical = canonicalKey(best.key, alias);
  return phrases.get(canonical) ?? best;
}

export function resolvePlace(
  text: string,
  locationText: string | null | undefined,
  jobId: string | null | undefined,
  jobsById: Map<string, PatternJob>,
  dict: EntityDictionaries,
  textTokensCache?: Map<string, string[]>
): Phrase | null {
  if (locationText) {
    const phrase = normalizePhrase(String(locationText).split(',')[0] ?? '');
    if (phrase) {
      const canonical = canonicalKey(phrase.key, dict.placeAlias);
      return dict.places.get(canonical) ?? { ...phrase, key: canonical };
    }
  }
  const job = jobId ? jobsById.get(jobId) : undefined;
  if (job?.location_text) {
    const phrase = normalizePhrase(String(job.location_text).split(',')[0] ?? '');
    if (phrase) {
      const canonical = canonicalKey(phrase.key, dict.placeAlias);
      return dict.places.get(canonical) ?? { ...phrase, key: canonical };
    }
  }
  const tokens = textTokensCache?.get(text) ?? rawWords(text).map(stemWord);
  const found = findPhraseInTokens(tokens, dict.places, dict.placeAlias);
  if (found) return found;
  const direct = placeFrom(text, null);
  if (direct) {
    const canonical = canonicalKey(direct, dict.placeAlias);
    return dict.places.get(canonical) ?? { key: canonical, tokens: canonical.split(' ') };
  }
  return null;
}

export function resolveClient(
  text: string,
  jobId: string | null | undefined,
  jobsById: Map<string, PatternJob>,
  dict: EntityDictionaries,
  textTokensCache?: Map<string, string[]>
): Phrase | null {
  const job = jobId ? jobsById.get(jobId) : undefined;
  if (job?.client) {
    const phrase = normalizeClient(String(job.client));
    if (phrase) {
      const canonical = canonicalKey(phrase.key, dict.clientAlias);
      return dict.clients.get(canonical) ?? { ...phrase, key: canonical };
    }
  }
  const tokens = textTokensCache?.get(text) ?? rawWords(text).map(stemWord);
  return findPhraseInTokens(tokens, dict.clients, dict.clientAlias);
}

export function kindTokensFor(text: string, entities: Phrase[]): Set<string> {
  const entityTokens = new Set<string>();
  for (const entity of entities) for (const token of entity.tokens) entityTokens.add(token);
  return new Set(tokenizeWords(text).filter((token) => !entityTokens.has(token)));
}

/* ── Grouping kinds of work ─────────────────────────────────────── */

type KindMember = {
  id: string;
  text: string;
  completedAt: string | null;
  completedMs: number;
  createdMs: number | null;
  parts: ZonedParts;
  durationMins: number | null;
  spanMins: number | null;
  estimateMins: number | null;
  surfaceDate: string | null;
  intendedTime: string | null;
  placeKey: string | null;
  clientKey: string | null;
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
    if (member.tokens.size === 0) continue;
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
    // reads as "price glazing", not alphabet soup. One shared token is enough
    // on small groups; larger groups need a real majority.
    const firstText = group.members[0].text.toLowerCase();
    const order = new Map<string, number>();
    rawWords(firstText).forEach((word, index) => {
      const stemmed = stemWord(word);
      if (!order.has(stemmed)) order.set(stemmed, index);
    });
    const rank = (token: string) => order.get(token) ?? 999;
    const threshold = group.members.length <= 2 ? 0.4 : 0.6;
    const shared = [...counts.entries()]
      .filter(([, count]) => count / group.members.length >= threshold)
      .sort((a, b) => b[1] - a[1] || rank(a[0]) - rank(b[0]))
      .map(([token]) => token);
    const fallback = [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || rank(a[0]) - rank(b[0]))
      .map(([token]) => token);
    const chosen = (shared.length > 0 ? shared : fallback).slice(0, 2);
    // Keep the owner's spelling ("order materials", not "order material").
    const displayCounts = new Map<string, Map<string, number>>();
    for (const member of group.members) {
      for (const word of rawWords(member.text)) {
        const stem = stemWord(word);
        const countsForStem = displayCounts.get(stem) ?? new Map<string, number>();
        countsForStem.set(word, (countsForStem.get(word) ?? 0) + 1);
        displayCounts.set(stem, countsForStem);
      }
    }
    const display = (token: string) => {
      const countsForStem = displayCounts.get(token);
      if (!countsForStem) return token;
      return [...countsForStem.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
    };
    const label = chosen.map(display).join(' ') || 'this work';
    return {
      key: chosen.join('-'),
      tokens: new Set(chosen.length > 0 ? chosen : fallback),
      members: group.members,
      label,
    };
  });
}

/* ── Candidate builders ─────────────────────────────────────────── */

type Candidate = Omit<PatternCard, 'applied'>;

type BuildContext = {
  nowMs: number;
  nowYear: number;
  timeZone?: string | null;
  nowDate: Date;
  workDays: number[];
};

function pickTargetDay(
  dominantDay: number | null,
  allDoneParts: Array<{ parts: ZonedParts }>,
  ctx: BuildContext
): { targetDay: number; targetDate: Date; targetYmd: string; targetLabel: string } {
  const doneByWeekday = new Map<number, number>();
  for (const row of allDoneParts) {
    doneByWeekday.set(row.parts.weekday, (doneByWeekday.get(row.parts.weekday) ?? 0) + 1);
  }
  const workDays = ctx.workDays.length > 0 ? ctx.workDays : [1, 2, 3, 4, 5];
  const candidates = workDays.filter((day) => day !== dominantDay);
  const targetDay = (candidates.length > 0 ? candidates : workDays)
    .map((day) => ({ day, load: doneByWeekday.get(day) ?? 0 }))
    .sort((a, b) => a.load - b.load || a.day - b.day)[0].day;
  const targetDate = nextWeekdayDate(ctx.nowDate, targetDay);
  const targetYmd = ymdFromDate(targetDate);
  const targetLabel = `${DAY_NAMES[targetDay]} ${targetDate.toLocaleDateString('en-NZ', { day: 'numeric', month: 'short' })}`;
  return { targetDay, targetDate, targetYmd, targetLabel };
}

function buildDurationCandidate(
  group: KindGroup,
  input: { nowMs: number; nowYear: number; timeZone?: string | null }
): { candidate: Candidate | null; waiting?: string } {
  const samples = group.members
    .filter((m) => m.durationMins != null && m.durationMins > 0)
    .map((m) => ({
      ...m,
      completedAt: m.completedAt as string,
      durationMins: m.durationMins as number,
    }));
  const days = new Set(samples.map((m) => m.parts.date));
  if (samples.length < MIN_DURATION_SAMPLES || days.size < MIN_DISTINCT_DAYS) {
    return { candidate: null };
  }

  const estimates = samples
    .map((m) => m.estimateMins)
    .filter((m): m is number => typeof m === 'number' && m > 0);
  if (estimates.length < 2) return { candidate: null };

  const medActual = median(samples.map((m) => m.durationMins));
  const medEstimate = median(estimates);
  const diff = medActual - medEstimate;
  const ratio = Math.abs(diff) / Math.max(medEstimate, 1);
  if (ratio < DURATION_MIN_RATIO || Math.abs(diff) < DURATION_MIN_DIFF_MINS) {
    return { candidate: null };
  }

  const newestMs = Math.max(...samples.map((m) => Date.parse(m.completedAt)));
  const ageDays = (input.nowMs - newestMs) / DAY_MS;
  if (!Number.isFinite(ageDays) || ageDays > DURATION_MAX_AGE_DAYS) {
    return {
      candidate: null,
      waiting: `“${group.label}” shows the same time gap ${samples.length} times, but the newest example is from ${dateLabel(
        samples.reduce((latest, m) => (Date.parse(m.completedAt) > Date.parse(latest) ? m.completedAt : latest), samples[0].completedAt),
        input.timeZone,
        input.nowYear
      )}. It returns when new work like it is finished.`,
    };
  }

  const label = capitalize(group.label);
  const offerMins = roundToFive(medActual);
  const sorted = [...samples].sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt));
  const firstSeen = sorted[sorted.length - 1].completedAt;
  const lastSeen = sorted[0].completedAt;
  const examples: PatternEvidenceExample[] = sorted.slice(0, 2).map((m) => ({
    id: m.id,
    label: m.text,
    date: m.completedAt,
    dateLabel: dateLabel(m.completedAt, input.timeZone, input.nowYear),
    meta: `took ${fmtMins(m.durationMins)}${m.estimateMins ? ` · planned ${fmtMins(m.estimateMins)}` : ''}`,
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

function buildSpanDurationCandidate(
  group: KindGroup,
  input: { nowMs: number; nowYear: number; timeZone?: string | null }
): { candidate: Candidate | null; waiting?: string } {
  const samples = group.members
    .filter((m) => m.spanMins != null && m.spanMins >= 5)
    .map((m) => ({
      ...m,
      completedAt: m.completedAt as string,
      spanMins: m.spanMins as number,
    }));
  const days = new Set(samples.map((m) => m.parts.date));
  if (samples.length < MIN_SPAN_SAMPLES || days.size < MIN_DISTINCT_DAYS) {
    return { candidate: null };
  }
  const estimates = samples
    .map((m) => m.estimateMins)
    .filter((m): m is number => typeof m === 'number' && m > 0);
  if (estimates.length < 3) return { candidate: null };

  const medSpan = median(samples.map((m) => m.spanMins));
  const medEstimate = median(estimates);
  const diff = medSpan - medEstimate;
  if (medSpan < medEstimate * (1 + SPAN_MIN_RATIO) || diff < SPAN_MIN_DIFF_MINS) {
    return { candidate: null };
  }

  const newestMs = Math.max(...samples.map((m) => Date.parse(m.completedAt)));
  const ageDays = (input.nowMs - newestMs) / DAY_MS;
  if (!Number.isFinite(ageDays) || ageDays > SPAN_MAX_AGE_DAYS) {
    return { candidate: null };
  }

  const label = capitalize(group.label);
  const offerMins = roundToFive(medSpan);
  const sorted = [...samples].sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt));
  const examples: PatternEvidenceExample[] = sorted.slice(0, 2).map((m) => ({
    id: m.id,
    label: m.text,
    date: m.completedAt,
    dateLabel: dateLabel(m.completedAt, input.timeZone, input.nowYear),
    meta: `add to done ${fmtMins(m.spanMins)}${m.estimateMins ? ` · planned ${fmtMins(m.estimateMins)}` : ''}`,
  }));

  const claim = `${label} usually takes about ${fmtMins(medSpan)} from when you add it to when you tick it off, not the ${fmtMins(medEstimate)} you allow.`;
  const consequence = `You plan ${fmtMins(medEstimate)} for each one, so days with ${group.label} run about ${fmtMins(diff)} over.`;

  const recency = 1 - Math.max(0, ageDays) / SPAN_MAX_AGE_DAYS;
  const ratio = diff / Math.max(medEstimate, 1);
  const score = (Math.min(samples.length, 8) + Math.min(ratio, 1.5) * 9 + recency * 2) * 0.85;

  return {
    candidate: {
      id: `duration:${group.key}`,
      kind: 'duration',
      label: group.label,
      claim,
      consequence,
      count: samples.length,
      period: `${samples.length} times, ${dateLabel(sorted[sorted.length - 1].completedAt, input.timeZone, input.nowYear)} – ${dateLabel(sorted[0].completedAt, input.timeZone, input.nowYear)}`,
      firstSeen: sorted[sorted.length - 1].completedAt,
      lastSeen: sorted[0].completedAt,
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

function buildPredictionDurationCandidate(
  group: KindGroup,
  predictions: PatternPrediction[],
  kindTokenForText: (text: string) => Set<string>,
  input: { nowMs: number; nowYear: number; timeZone?: string | null }
): Candidate | null {
  if (predictions.length === 0) return null;
  const samples: Array<{
    id: string;
    text: string;
    when: string;
    parts: ZonedParts;
    actualMins: number;
    estimateMins: number;
  }> = [];
  for (const row of predictions) {
    if (!row.task_text) continue;
    if (row.actual_source === 'lifecycle') continue;
    const actual = typeof row.actual_mins === 'number' && row.actual_mins >= 1 ? row.actual_mins : null;
    const estimate =
      typeof row.suggested_mins === 'number' && row.suggested_mins > 0
        ? row.suggested_mins
        : typeof row.estimated_mins === 'number' && row.estimated_mins > 0
          ? row.estimated_mins
          : null;
    if (actual == null || estimate == null) continue;
    const when = row.completed_at ?? row.logged_at ?? null;
    if (!when) continue;
    const parts = zonedParts(when, input.timeZone);
    if (!parts) continue;
    const tokens = kindTokenForText(String(row.task_text));
    const clusterTokens = row.cluster_label ? tokenizeWords(String(row.cluster_label)) : [];
    const matches =
      jaccard(tokens, group.tokens) >= 0.45 ||
      (clusterTokens.length > 0 && jaccard(new Set(clusterTokens), group.tokens) >= 0.45);
    if (!matches) continue;
    samples.push({
      id: row.id ?? `prediction:${samples.length}`,
      text: String(row.task_text),
      when,
      parts,
      actualMins: actual,
      estimateMins: estimate,
    });
  }
  if (samples.length < MIN_DURATION_SAMPLES) return null;
  const days = new Set(samples.map((s) => s.parts.date));
  if (days.size < MIN_DISTINCT_DAYS) return null;
  const medActual = median(samples.map((s) => s.actualMins));
  const medEstimate = median(samples.map((s) => s.estimateMins));
  const diff = medActual - medEstimate;
  const ratio = Math.abs(diff) / Math.max(medEstimate, 1);
  if (ratio < DURATION_MIN_RATIO || Math.abs(diff) < DURATION_MIN_DIFF_MINS) return null;
  const newestMs = Math.max(...samples.map((s) => Date.parse(s.when)));
  const ageDays = (input.nowMs - newestMs) / DAY_MS;
  if (!Number.isFinite(ageDays) || ageDays > DURATION_MAX_AGE_DAYS) return null;

  const label = capitalize(group.label);
  const offerMins = roundToFive(medActual);
  const sorted = [...samples].sort((a, b) => Date.parse(b.when) - Date.parse(a.when));
  const over = diff > 0;
  const claim = over
    ? `${label} takes about ${fmtMins(medActual)}, not the ${fmtMins(medEstimate)} your estimates allow.`
    : `${label} takes about ${fmtMins(medActual)}, less than the ${fmtMins(medEstimate)} your estimates allow.`;
  const consequence = over
    ? `Dokkit plans ${fmtMins(medEstimate)} for each one, so days with ${group.label} run about ${fmtMins(diff)} over.`
    : `Dokkit plans ${fmtMins(medEstimate)} for each one, so you have about ${fmtMins(Math.abs(diff))} spare.`;
  const examples: PatternEvidenceExample[] = sorted.slice(0, 2).map((s) => ({
    id: s.id,
    label: s.text,
    date: s.when,
    dateLabel: dateLabel(s.when, input.timeZone, input.nowYear),
    meta: `took ${fmtMins(s.actualMins)} · estimated ${fmtMins(s.estimateMins)}`,
  }));
  const recency = 1 - Math.max(0, ageDays) / DURATION_MAX_AGE_DAYS;
  const score = (Math.min(samples.length, 8) + Math.min(ratio, 1.5) * 10 + recency * 2) * 0.75;
  return {
    id: `duration:${group.key}`,
    kind: 'duration',
    label: group.label,
    claim,
    consequence,
    count: samples.length,
    period: `${samples.length} times, ${dateLabel(sorted[sorted.length - 1].when, input.timeZone, input.nowYear)} – ${dateLabel(sorted[0].when, input.timeZone, input.nowYear)}`,
    firstSeen: sorted[sorted.length - 1].when,
    lastSeen: sorted[0].when,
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
  };
}

type PlaceSample = {
  id: string;
  source: 'task' | 'meeting';
  text: string;
  when: string;
  durationMins: number | null;
  estimateMins: number | null;
  parts: ZonedParts;
};

function buildPlaceDurationCandidate(
  entityKind: 'place' | 'client',
  key: string,
  labelText: string,
  samples: PlaceSample[],
  input: { nowMs: number; nowYear: number; timeZone?: string | null; overallMedian: number }
): { candidate: Candidate | null; waiting?: string } {
  const timed = samples.filter(
    (s): s is PlaceSample & { durationMins: number } =>
      typeof s.durationMins === 'number' && s.durationMins > 0
  );
  const sortedByDate = [...timed].sort((a, b) => Date.parse(b.when) - Date.parse(a.when));
  const days = new Set(sortedByDate.map((s) => s.parts.date));
  if (timed.length < MIN_DURATION_SAMPLES || days.size < MIN_DISTINCT_DAYS) {
    return { candidate: null };
  }

  const medDuration = median(timed.map((s) => s.durationMins));
  const estimates = timed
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

  const newestMs = Date.parse(sortedByDate[0].when);
  const ageDays = (input.nowMs - newestMs) / DAY_MS;
  if (!Number.isFinite(ageDays) || ageDays > PLACE_MAX_AGE_DAYS) {
    return {
      candidate: null,
      waiting: `“${titleCase(labelText)}” visits still take about ${fmtMins(medDuration)}, but the newest example is from ${dateLabel(
        sortedByDate[0].when,
        input.timeZone,
        input.nowYear
      )}. It returns with a new visit.`,
    };
  }

  const title = titleCase(labelText);
  const preposition = entityKind === 'client' ? 'for' : 'at';
  const offerMins = roundToQuarter(medDuration);
  const partWord =
    medDuration >= 240
      ? 'half a day'
      : medDuration >= 180
        ? 'a long half day'
        : medDuration >= 120
          ? 'a couple of hours'
          : 'a good chunk of time';

  const claim = `Work ${preposition} ${title} takes about ${fmtMins(medDuration)}.`;
  const consequence =
    medEstimate != null
      ? `A ${title} visit takes ${partWord}, not ${fmtMins(medEstimate)}. Keep the rest of the day clear.`
      : `A ${title} visit takes ${partWord}. Keep the rest of the day clear.`;

  const examples: PatternEvidenceExample[] = sortedByDate.slice(0, 2).map((s) => ({
    id: s.id,
    label: s.text,
    date: s.when,
    dateLabel: dateLabel(s.when, input.timeZone, input.nowYear),
    meta: s.source === 'meeting' ? `meeting · ${fmtMins(s.durationMins)}` : `took ${fmtMins(s.durationMins)}`,
  }));

  const recency = 1 - Math.max(0, ageDays) / PLACE_MAX_AGE_DAYS;
  const score = Math.min(timed.length, 8) * 1.1 + medDuration / 60 + recency * 2;

  return {
    candidate: {
      id: `${entityKind}:${key}`,
      kind: 'place',
      label: labelText,
      claim,
      consequence,
      count: timed.length,
      period: `${timed.length} times, ${dateLabel(sortedByDate[sortedByDate.length - 1].when, input.timeZone, input.nowYear)} – ${dateLabel(sortedByDate[0].when, input.timeZone, input.nowYear)}`,
      firstSeen: sortedByDate[sortedByDate.length - 1].when,
      lastSeen: sortedByDate[0].when,
      examples,
      action: {
        kind: 'duration_rule',
        buttonLabel: `Use ${fmtMins(offerMins)} for ${title}`,
        preview: `Capture will offer ${fmtMins(offerMins)} for tasks that mention ${title}.`,
        payload: {
          tokens: labelText.split(' '),
          mins: offerMins,
          label: title,
          claim,
          consequence,
        },
      },
      score,
    },
  };
}

function buildPlaceDayCandidate(
  entityKind: 'place' | 'client',
  key: string,
  labelText: string,
  samples: PlaceSample[],
  allDoneParts: Array<{ parts: ZonedParts }>,
  ctx: BuildContext
): { candidate: Candidate | null; waiting?: string } {
  const byDay = new Map<string, { weekday: number; hour: number; sample: PlaceSample }>();
  for (const sample of [...samples].sort((a, b) => Date.parse(b.when) - Date.parse(a.when))) {
    if (!byDay.has(sample.parts.date)) {
      byDay.set(sample.parts.date, { weekday: sample.parts.weekday, hour: sample.parts.hour, sample });
    }
  }
  const daySamples = [...byDay.values()];
  if (daySamples.length < MIN_WEEKDAY_SAMPLES) return { candidate: null };
  const weeks = new Set(daySamples.map((s) => weekKeyOf(s.sample.parts.date)));
  if (weeks.size < MIN_WEEKDAY_WEEKS) return { candidate: null };
  const counts = new Map<number, number>();
  for (const day of daySamples) counts.set(day.weekday, (counts.get(day.weekday) ?? 0) + 1);
  const [dominantDay, dominantCount] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  const concentration = dominantCount / daySamples.length;
  if (concentration < WEEKDAY_CONCENTRATION) return { candidate: null };

  const newestMs = Math.max(...daySamples.map((d) => Date.parse(d.sample.when)));
  const ageDays = (ctx.nowMs - newestMs) / DAY_MS;
  if (!Number.isFinite(ageDays) || ageDays > WEEKDAY_MAX_AGE_DAYS) return { candidate: null };

  const title = titleCase(labelText);
  const dayName = DAY_NAMES[dominantDay];
  const verb = entityKind === 'client' ? 'work for' : 'go to';
  const noun = entityKind === 'client' ? `Work for ${title}` : `${title} visits`;
  const claim = `You usually ${verb} ${title} on ${dayName}s.`;
  const consequence = `${dominantCount} of your ${daySamples.length} ${title} visits land on ${dayName}s, so ${dayName}s run heavy.`;
  const target = pickTargetDay(dominantDay, allDoneParts, ctx);
  const durations = samples
    .map((s) => s.durationMins)
    .filter((m): m is number => typeof m === 'number' && m > 0);
  const blockMins = roundToQuarter(durations.length > 0 ? median(durations) : 60);
  const taskText = entityKind === 'client' ? `Plan ${title} work` : `Plan ${title} visit`;
  const newestFirst = [...daySamples].sort((a, b) => Date.parse(b.sample.when) - Date.parse(a.sample.when));
  const examples: PatternEvidenceExample[] = newestFirst.slice(0, 2).map((day) => ({
    id: day.sample.id,
    label: day.sample.text,
    date: day.sample.when,
    dateLabel: dateLabel(day.sample.when, ctx.timeZone, ctx.nowYear),
    meta:
      day.sample.source === 'meeting'
        ? `meeting · ${day.sample.durationMins ? fmtMins(day.sample.durationMins) : 'booked'}`
        : `${dayName} ${periodWordFor(day.hour)}`,
  }));
  const recency = 1 - Math.max(0, ageDays) / WEEKDAY_MAX_AGE_DAYS;
  const score = concentration * 5.6 + Math.min(daySamples.length, 8) * 0.7 + recency;

  return {
    candidate: {
      id: `weekday:${entityKind}:${key}`,
      kind: 'weekday',
      label: noun,
      claim,
      consequence,
      count: daySamples.length,
      period: `${daySamples.length} times over ${weeks.size} weeks, ${dateLabel(newestFirst[newestFirst.length - 1].sample.when, ctx.timeZone, ctx.nowYear)} – ${dateLabel(newestFirst[0].sample.when, ctx.timeZone, ctx.nowYear)}`,
      firstSeen: newestFirst[newestFirst.length - 1].sample.when,
      lastSeen: newestFirst[0].sample.when,
      examples,
      action: {
        kind: 'weekday_task',
        buttonLabel: `Plan ${title} for ${dayName}`,
        preview: `Adds the task “${taskText}” to ${target.targetLabel}, ${fmtMins(blockMins)}.`,
        payload: {
          text: taskText,
          date: target.targetYmd,
          mins: blockMins,
          label: noun,
          claim,
          consequence,
        },
      },
      score,
    },
  };
}

function buildWeekdayCandidate(
  group: KindGroup,
  allDoneParts: Array<{ parts: ZonedParts }>,
  ctx: BuildContext
): { candidate: Candidate | null; waiting?: string } {
  const samples = group.members
    .filter((m) => m.completedAt != null)
    .map((m) => ({ member: m, parts: m.parts }));
  if (samples.length < MIN_WEEKDAY_SAMPLES) return { candidate: null };

  // One sample per local day so a burst in one afternoon cannot fake a routine.
  const byDay = new Map<string, { weekday: number; hour: number; sample: typeof samples[number] }>();
  for (const sample of samples) {
    const dayKey = sample.parts.date;
    if (!byDay.has(dayKey)) {
      byDay.set(dayKey, { weekday: sample.parts.weekday, hour: sample.parts.hour, sample });
    }
  }
  const daySamples = [...byDay.values()];
  const weeks = new Set(daySamples.map((s) => weekKeyOf(s.sample.parts.date)));
  if (daySamples.length < MIN_WEEKDAY_SAMPLES || weeks.size < MIN_WEEKDAY_WEEKS) {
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

  const newestFirst = [...daySamples].sort((a, b) =>
    Date.parse(b.sample.member.completedAt as string) - Date.parse(a.sample.member.completedAt as string)
  );
  const newestMs = Date.parse(newestFirst[0].sample.member.completedAt as string);
  const ageDays = (ctx.nowMs - newestMs) / DAY_MS;
  if (!Number.isFinite(ageDays) || ageDays > WEEKDAY_MAX_AGE_DAYS) {
    return {
      candidate: null,
      waiting: `“${label}” keeps landing on ${dayName}s, but the newest example is from ${dateLabel(
        newestFirst[0].sample.member.completedAt ?? null,
        ctx.timeZone,
        ctx.nowYear
      )}. It returns with a new ${label} task.`,
    };
  }

  const claim = period
    ? `You usually do ${label} on ${dayName} ${period}.`
    : `You usually do ${label} on ${dayName}s.`;
  const consequence = `${capitalize(dayName)}s carry ${dominantCount} of your ${daySamples.length} ${label} sessions, so ${dayName}s run heavy.`;

  const target = pickTargetDay(dominantDay, allDoneParts, ctx);
  const durations = samples
    .map((s) => s.member.durationMins)
    .filter((m): m is number => typeof m === 'number' && m > 0);
  const blockMins = roundToQuarter(durations.length > 0 ? median(durations) : 60);
  const taskText = `Plan ${label}`;

  const examples: PatternEvidenceExample[] = newestFirst.slice(0, 2).map((day) => ({
    id: day.sample.member.id,
    label: day.sample.member.text,
    date: day.sample.member.completedAt ?? null,
    dateLabel: dateLabel(day.sample.member.completedAt ?? null, ctx.timeZone, ctx.nowYear),
    meta: `${DAY_NAMES[day.weekday]} ${periodWordFor(day.hour)}${day.sample.member.durationMins ? ` · ${fmtMins(day.sample.member.durationMins)}` : ''}`,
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
      period: `${daySamples.length} times over ${weeks.size} weeks, ${dateLabel(newestFirst[newestFirst.length - 1].sample.member.completedAt ?? null, ctx.timeZone, ctx.nowYear)} – ${dateLabel(newestFirst[0].sample.member.completedAt ?? null, ctx.timeZone, ctx.nowYear)}`,
      firstSeen: newestFirst[newestFirst.length - 1].sample.member.completedAt ?? null,
      lastSeen: newestFirst[0].sample.member.completedAt ?? null,
      examples,
      action: {
        kind: 'weekday_task',
        buttonLabel: `Plan ${label} for ${dayName}`,
        preview: `Adds the task “${taskText}” to ${target.targetLabel}, ${fmtMins(blockMins)}.`,
        payload: {
          text: taskText,
          date: target.targetYmd,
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

function buildTimeOfDayCandidate(
  group: KindGroup,
  ctx: BuildContext
): { candidate: Candidate | null; waiting?: string } {
  const samples = group.members.filter((m) => m.completedAt != null);
  if (samples.length < TIME_OF_DAY_MIN_SAMPLES) return { candidate: null };
  const byDay = new Map<string, { weekday: number; hour: number; sample: KindMember }>();
  for (const member of samples) {
    if (!byDay.has(member.parts.date)) {
      byDay.set(member.parts.date, { weekday: member.parts.weekday, hour: member.parts.hour, sample: member });
    }
  }
  const daySamples = [...byDay.values()];
  if (daySamples.length < MIN_WEEKDAY_SAMPLES) return { candidate: null };
  const weeks = new Set(daySamples.map((s) => weekKeyOf(s.sample.parts.date)));
  if (weeks.size < MIN_WEEKDAY_WEEKS) return { candidate: null };

  const periodCounts = new Map<string, number>();
  for (const day of daySamples) {
    const word = periodWordFor(day.hour);
    periodCounts.set(word, (periodCounts.get(word) ?? 0) + 1);
  }
  const [dominantPeriod, periodCount] = [...periodCounts.entries()].sort((a, b) => b[1] - a[1])[0];
  const concentration = periodCount / daySamples.length;
  if (concentration < TIME_OF_DAY_CONCENTRATION) return { candidate: null };

  const newestFirst = [...daySamples].sort((a, b) => b.sample.completedMs - a.sample.completedMs);
  const newestMs = newestFirst[0].sample.completedMs;
  const ageDays = (ctx.nowMs - newestMs) / DAY_MS;
  if (!Number.isFinite(ageDays) || ageDays > WEEKDAY_MAX_AGE_DAYS) {
    return {
      candidate: null,
      waiting: `“${group.label}” usually lands in the ${dominantPeriod}, but the newest example is from ${dateLabel(
        newestFirst[0].sample.completedAt,
        ctx.timeZone,
        ctx.nowYear
      )}.`,
    };
  }

  const label = group.label;
  const claim = `You usually do ${label} in the ${dominantPeriod}.`;
  const consequence = `${periodCount} of your ${daySamples.length} ${label} sessions land in the ${dominantPeriod}, so that part of the day fills first.`;
  const target = pickTargetDay(null, samples.map((m) => ({ parts: m.parts })), ctx);
  const durations = samples
    .map((m) => m.durationMins)
    .filter((m): m is number => typeof m === 'number' && m > 0);
  const blockMins = roundToQuarter(durations.length > 0 ? median(durations) : 60);
  const slotMinutes =
    dominantPeriod === 'morning' ? 9 * 60 : dominantPeriod === 'afternoon' ? 13 * 60 : dominantPeriod === 'evening' ? 18 * 60 : 21 * 60;
  const intendedTime = clockLabel(slotMinutes);
  const taskText = `Plan ${label}`;
  const examples: PatternEvidenceExample[] = newestFirst.slice(0, 2).map((day) => ({
    id: day.sample.id,
    label: day.sample.text,
    date: day.sample.completedAt,
    dateLabel: dateLabel(day.sample.completedAt, ctx.timeZone, ctx.nowYear),
    meta: `${DAY_NAMES[day.weekday]} ${periodWordFor(day.hour)}${day.sample.durationMins ? ` · ${fmtMins(day.sample.durationMins)}` : ''}`,
  }));
  const recency = 1 - Math.max(0, ageDays) / WEEKDAY_MAX_AGE_DAYS;
  const score = concentration * 5 + Math.min(daySamples.length, 8) * 0.7 + recency;

  return {
    candidate: {
      id: `timeofday:${group.key}`,
      kind: 'timeofday',
      label,
      claim,
      consequence,
      count: daySamples.length,
      period: `${daySamples.length} times over ${weeks.size} weeks, ${dateLabel(newestFirst[newestFirst.length - 1].sample.completedAt, ctx.timeZone, ctx.nowYear)} – ${dateLabel(newestFirst[0].sample.completedAt, ctx.timeZone, ctx.nowYear)}`,
      firstSeen: newestFirst[newestFirst.length - 1].sample.completedAt,
      lastSeen: newestFirst[0].sample.completedAt,
      examples,
      action: {
        kind: 'weekday_task',
        buttonLabel: `Plan ${label} for ${DAY_NAMES[target.targetDay]} ${dominantPeriod}`,
        preview: `Adds the task “${taskText}” to ${target.targetLabel} at ${intendedTime}, ${fmtMins(blockMins)}.`,
        payload: {
          text: taskText,
          date: target.targetYmd,
          mins: blockMins,
          intended_time: intendedTime,
          label,
          claim,
          consequence,
        },
      },
      score,
    },
  };
}

function buildCarryCandidate(
  group: KindGroup,
  allDoneParts: Array<{ parts: ZonedParts }>,
  ctx: BuildContext
): { candidate: Candidate | null; waiting?: string } {
  const samples: Array<{
    member: KindMember;
    plannedDate: string;
    completedDate: string;
    slipDays: number;
    parts: ZonedParts;
  }> = [];
  for (const member of group.members) {
    if (!member.completedAt) continue;
    const anchor = member.surfaceDate;
    if (!anchor || !/^\d{4}-\d{2}-\d{2}$/.test(anchor)) continue;
    const slip = daysBetween(member.parts.date, anchor);
    if (slip == null) continue;
    samples.push({
      member,
      plannedDate: anchor,
      completedDate: member.parts.date,
      slipDays: slip,
      parts: member.parts,
    });
  }
  if (samples.length < CARRY_MIN_SAMPLES) return { candidate: null };
  const plannedDays = new Set(samples.map((s) => s.plannedDate));
  if (plannedDays.size < MIN_DISTINCT_DAYS) return { candidate: null };
  const weeks = new Set(samples.map((s) => weekKeyOf(s.plannedDate)));
  if (weeks.size < MIN_WEEKDAY_WEEKS) return { candidate: null };

  const late = samples.filter((s) => s.slipDays >= 1);
  const lateConcentration = late.length / samples.length;
  if (lateConcentration < CARRY_CONCENTRATION) return { candidate: null };
  const medianSlip = median(late.map((s) => s.slipDays));
  if (medianSlip < 1) return { candidate: null };

  const newest = [...samples].sort(
    (a, b) => Date.parse(b.member.completedAt as string) - Date.parse(a.member.completedAt as string)
  );
  const newestMs = Date.parse(newest[0].member.completedAt as string);
  const ageDays = (ctx.nowMs - newestMs) / DAY_MS;
  if (!Number.isFinite(ageDays) || ageDays > CARRY_MAX_AGE_DAYS) {
    return {
      candidate: null,
      waiting: `“${group.label}” usually slips past its planned day, but the newest example is from ${dateLabel(
        newest[0].member.completedAt,
        ctx.timeZone,
        ctx.nowYear
      )}.`,
    };
  }

  const label = capitalize(group.label);
  const slipWord = medianSlip === 1 ? 'a day' : `${Math.round(medianSlip)} days`;
  const claim = `${label} usually slips past the day you plan it for.`;
  const consequence = `It is ticked off about ${slipWord} late on average, so it sits on your list across days. Plan it on a lighter day.`;
  const target = pickTargetDay(null, allDoneParts, ctx);
  const durations = group.members
    .map((m) => m.durationMins)
    .filter((m): m is number => typeof m === 'number' && m > 0);
  const blockMins = roundToQuarter(durations.length > 0 ? median(durations) : 45);
  const taskText = `Plan ${group.label}`;
  const examples: PatternEvidenceExample[] = newest.slice(0, 2).map((s) => ({
    id: s.member.id,
    label: s.member.text,
    date: s.member.completedAt,
    dateLabel: dateLabel(s.member.completedAt, ctx.timeZone, ctx.nowYear),
    meta: `planned ${dateLabel(`${s.plannedDate}T12:00:00.000Z`, 'UTC', ctx.nowYear)} · done ${dateLabel(s.member.completedAt, ctx.timeZone, ctx.nowYear)}`,
  }));
  const recency = 1 - Math.max(0, ageDays) / CARRY_MAX_AGE_DAYS;
  const score = lateConcentration * 6 + Math.min(samples.length, 8) * 0.8 + recency;

  return {
    candidate: {
      id: `carry:${group.key}`,
      kind: 'carry',
      label: group.label,
      claim,
      consequence,
      count: late.length,
      period: `${late.length} of ${samples.length} times, ${dateLabel(newest[newest.length - 1].member.completedAt, ctx.timeZone, ctx.nowYear)} – ${dateLabel(newest[0].member.completedAt, ctx.timeZone, ctx.nowYear)}`,
      firstSeen: newest[newest.length - 1].member.completedAt,
      lastSeen: newest[0].member.completedAt,
      examples,
      action: {
        kind: 'weekday_task',
        buttonLabel: `Plan ${group.label} for ${DAY_NAMES[target.targetDay]}`,
        preview: `Adds the task “${taskText}” to ${target.targetLabel}, ${fmtMins(blockMins)}.`,
        payload: {
          text: taskText,
          date: target.targetYmd,
          mins: blockMins,
          label: group.label,
          claim,
          consequence,
        },
      },
      score,
    },
  };
}

const MEETING_KIND_LABELS: Record<string, string> = {
  appointment: 'appointments',
  meeting: 'meetings',
  call: 'calls',
  inspection: 'inspections',
  event: 'events',
  booking: 'bookings',
  other: 'meetings',
};

type MeetingSample = {
  id: string;
  text: string;
  kindLabel: string;
  when: string;
  parts: ZonedParts;
  durationMins: number | null;
};

function meetingWhen(meeting: PatternMeeting): string | null {
  if (meeting.start_time && meeting.start_time.includes('T') && Number.isFinite(Date.parse(meeting.start_time))) {
    return meeting.start_time;
  }
  const time = meeting.start_time && /^\d{2}:\d{2}/.test(meeting.start_time)
    ? meeting.start_time.slice(0, 5)
    : null;
  if (time) {
    if (meeting.planned_date && /^\d{4}-\d{2}-\d{2}$/.test(meeting.planned_date)) {
      const combined = `${meeting.planned_date}T${time}:00`;
      if (Number.isFinite(Date.parse(combined))) return combined;
    }
    if (meeting.created_at && Number.isFinite(Date.parse(meeting.created_at))) {
      const datePart = meeting.created_at.slice(0, 10);
      const combined = `${datePart}T${time}:00`;
      if (Number.isFinite(Date.parse(combined))) return combined;
    }
  }
  return meeting.created_at && Number.isFinite(Date.parse(meeting.created_at)) ? meeting.created_at : null;
}

function buildMeetingSlotCandidate(
  kindLabel: string,
  samples: MeetingSample[],
  allDoneParts: Array<{ parts: ZonedParts }>,
  ctx: BuildContext
): { candidate: Candidate | null; waiting?: string } {
  if (samples.length < MEETING_MIN_SAMPLES) return { candidate: null };
  const days = new Set(samples.map((s) => s.parts.date));
  const weeks = new Set(samples.map((s) => weekKeyOf(s.parts.date)));
  if (days.size < MIN_DISTINCT_DAYS || weeks.size < MIN_WEEKDAY_WEEKS) return { candidate: null };

  const bucketOf = (parts: ZonedParts) => parts.hour * 2 + (parts.minute >= 30 ? 1 : 0);
  const slotKey = (parts: ZonedParts) => `${parts.weekday}:${bucketOf(parts)}`;
  const slotCounts = new Map<string, { count: number; weekday: number; bucket: number }>();
  for (const sample of samples) {
    const key = slotKey(sample.parts);
    const existing = slotCounts.get(key) ?? { count: 0, weekday: sample.parts.weekday, bucket: bucketOf(sample.parts) };
    existing.count += 1;
    slotCounts.set(key, existing);
  }
  const sortedSlots = [...slotCounts.values()].sort((a, b) => b.count - a.count);
  const bestSlot = sortedSlots[0];
  let weekday: number | null = bestSlot.weekday;
  let bucket = bestSlot.bucket;
  let dominantCount = bestSlot.count;
  let matched: MeetingSample[] = samples.filter(
    (s) => s.parts.weekday === bestSlot.weekday && bucketOf(s.parts) === bestSlot.bucket
  );

  if (dominantCount / samples.length < MEETING_CONCENTRATION) {
    const bucketCounts = new Map<number, number>();
    for (const sample of samples) {
      const b = bucketOf(sample.parts);
      bucketCounts.set(b, (bucketCounts.get(b) ?? 0) + 1);
    }
    const [bestBucket, bestBucketCount] = [...bucketCounts.entries()].sort((a, b) => b[1] - a[1])[0];
    if (bestBucketCount / samples.length < MEETING_CONCENTRATION) return { candidate: null };
    weekday = null;
    bucket = bestBucket;
    dominantCount = bestBucketCount;
    matched = samples.filter((s) => bucketOf(s.parts) === bestBucket);
  }

  const newestMs = Math.max(...samples.map((s) => Date.parse(s.when)));
  const ageDays = (ctx.nowMs - newestMs) / DAY_MS;
  if (!Number.isFinite(ageDays) || ageDays > MEETING_MAX_AGE_DAYS) {
    return {
      candidate: null,
      waiting: `Your ${kindLabel} keep landing at ${slotLabel(bucket * 30)}${weekday != null ? ` on ${DAY_NAMES[weekday]}s` : ''}, but the newest is from ${dateLabel(
        samples.reduce((latest, s) => (Date.parse(s.when) > Date.parse(latest) ? s.when : latest), samples[0].when),
        ctx.timeZone,
        ctx.nowYear
      )}.`,
    };
  }

  const minutesOfDay = bucket * 30;
  const timeText = slotLabel(minutesOfDay);
  const clockText = clockLabel(minutesOfDay);
  const claim =
    weekday != null
      ? `Most of your ${kindLabel} start at ${timeText} on ${DAY_NAMES[weekday]}s.`
      : `Most of your ${kindLabel} start at ${timeText}.`;
  const consequence =
    weekday != null
      ? `${dominantCount} of ${samples.length} start then, so keep ${DAY_NAMES[weekday]} ${timeText} clear.`
      : `${dominantCount} of ${samples.length} start then, so protect that time for ${kindLabel}.`;

  const target = pickTargetDay(weekday, allDoneParts, ctx);
  const durations = matched
    .map((s) => s.durationMins)
    .filter((m): m is number => typeof m === 'number' && m > 0);
  const blockMins = roundToQuarter(durations.length > 0 ? median(durations) : 60);
  const taskText = `Plan ${kindLabel}`;
  const sorted = [...samples].sort((a, b) => Date.parse(b.when) - Date.parse(a.when));
  const examples: PatternEvidenceExample[] = sorted.slice(0, 2).map((s) => ({
    id: s.id,
    label: s.text,
    date: s.when,
    dateLabel: dateLabel(s.when, ctx.timeZone, ctx.nowYear),
    meta: `${DAY_NAMES[s.parts.weekday]} ${slotLabel(s.parts.minutesOfDay)}${s.durationMins ? ` · ${fmtMins(s.durationMins)}` : ''}`,
  }));
  const recency = 1 - Math.max(0, ageDays) / MEETING_MAX_AGE_DAYS;
  const concentration = dominantCount / samples.length;
  const score = concentration * 5.8 + Math.min(samples.length, 8) * 0.7 + recency;

  return {
    candidate: {
      id: `meeting:${kindLabel}`,
      kind: 'meeting',
      label: kindLabel,
      claim,
      consequence,
      count: dominantCount,
      period: `${dominantCount} of ${samples.length} times over ${weeks.size} weeks, ${dateLabel(sorted[sorted.length - 1].when, ctx.timeZone, ctx.nowYear)} – ${dateLabel(sorted[0].when, ctx.timeZone, ctx.nowYear)}`,
      firstSeen: sorted[sorted.length - 1].when,
      lastSeen: sorted[0].when,
      examples,
      action: {
        kind: 'weekday_task',
        buttonLabel: `Plan ${kindLabel} for ${DAY_NAMES[target.targetDay]}`,
        preview: `Adds the task “${taskText}” to ${target.targetLabel} at ${clockText}, ${fmtMins(blockMins)}.`,
        payload: {
          text: taskText,
          date: target.targetYmd,
          mins: blockMins,
          intended_time: clockText,
          label: kindLabel,
          claim,
          consequence,
        },
      },
      score,
    },
  };
}

/* ── Selection helpers ──────────────────────────────────────────── */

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

/**
 * Pick the strongest cards while making sure one signal class cannot fill the
 * whole page. If the five strongest are all the same kind and another kind has
 * a real candidate, the weakest of those five makes room for it.
 */
function selectTop(ranked: Candidate[], appliedIds: Set<string>): Candidate[] {
  const top = ranked.slice(0, SHOW_LIMIT);
  if (top.length === SHOW_LIMIT && new Set(top.map((c) => c.kind)).size === 1) {
    const alt = ranked.find((c) => c.kind !== top[0].kind);
    if (alt && !top.includes(alt)) {
      top[top.length - 1] = alt;
      top.sort((a, b) => b.score - a.score);
    }
  }
  for (const candidate of ranked.slice(SHOW_LIMIT)) {
    if (appliedIds.has(candidate.id)) top.push(candidate);
  }
  return top;
}

/* ── Generation ─────────────────────────────────────────────────── */

export function generatePatterns(input: GeneratePatternsInput): GeneratePatternsResult {
  const nowMs = Date.parse(input.now);
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const nowDate = new Date(safeNow);
  const nowYear = nowDate.getUTCFullYear();
  const timeZone = input.timeZone ?? null;
  const ctx: BuildContext = {
    nowMs: safeNow,
    nowYear,
    timeZone,
    nowDate,
    workDays: input.workDays && input.workDays.length > 0 ? input.workDays : [1, 2, 3, 4, 5],
  };
  const actions = (input.actions ?? []).filter((row) => row.active !== false);
  const activeByKey = new Map(actions.map((row) => [row.pattern_key, row]));
  const dismissedByKey = new Map(
    actions.filter((row) => row.kind === 'dismissed').map((row) => [row.pattern_key, row])
  );
  const ruleRows = actions.filter((row) => row.kind === 'duration_rule' || row.kind === 'weekday_task');

  const jobs = input.jobs ?? [];
  const jobsById = new Map(jobs.map((job) => [job.id, job]));

  const doneTasks = (input.tasks ?? []).filter(
    (task) =>
      task.status === 'done' &&
      task.completed_at != null &&
      Number.isFinite(Date.parse(task.completed_at))
  );
  const liveMeetings = (input.meetings ?? []).filter(
    (meeting) => meeting.status !== 'cancelled' && meeting.status !== 'no_show'
  );

  const entitySources: RawEntitySource[] = [
    ...doneTasks.map((task) => ({
      id: `task:${task.id}`,
      text: task.text,
      location_text: task.location_text,
      job_id: task.job_id,
      isMeeting: false,
    })),
    ...liveMeetings.map((meeting) => ({
      id: `meeting:${meeting.id}`,
      text: meeting.text,
      location_text: meeting.location_text,
      job_id: meeting.job_id,
      isMeeting: true,
    })),
  ];
  const dict = buildEntityDictionaries(entitySources, jobs);
  const textTokenCache = new Map<string, string[]>();
  const tokensFor = (text: string) => {
    let cached = textTokenCache.get(text);
    if (!cached) {
      cached = rawWords(text).map(stemWord);
      textTokenCache.set(text, cached);
    }
    return cached;
  };

  const kindMembers: KindMember[] = [];
  const placeSamples = new Map<string, { entityKind: 'place' | 'client'; label: string; samples: PlaceSample[] }>();
  const allDurations: number[] = [];
  const allDoneParts: Array<{ parts: ZonedParts }> = [];

  const addEntitySample = (
    entityKind: 'place' | 'client',
    key: string,
    label: string,
    sample: PlaceSample
  ) => {
    const mapKey = `${entityKind}:${key}`;
    const bucket = placeSamples.get(mapKey) ?? { entityKind, label, samples: [] };
    bucket.samples.push(sample);
    placeSamples.set(mapKey, bucket);
  };

  for (const task of doneTasks) {
    const completedAt = task.completed_at as string;
    const parts = zonedParts(completedAt, timeZone);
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
    const estimate =
      typeof task.estimate_mins === 'number' && task.estimate_mins > 0 ? task.estimate_mins : null;

    const createdMs =
      task.created_at && Number.isFinite(Date.parse(task.created_at))
        ? Date.parse(task.created_at)
        : null;
    let spanMins: number | null = null;
    if (createdMs != null) {
      const createdParts = zonedParts(task.created_at as string, timeZone);
      const elapsed = Date.parse(completedAt) - createdMs;
      if (
        createdParts &&
        createdParts.date === parts.date &&
        elapsed >= 5 * MINUTE_MS &&
        elapsed <= 8 * HOUR_MS
      ) {
        spanMins = Math.round(elapsed / MINUTE_MS);
      }
    }
    if (duration != null) allDurations.push(duration);

    const place = resolvePlace(task.text, task.location_text, task.job_id, jobsById, dict, textTokenCache);
    const client = resolveClient(task.text, task.job_id, jobsById, dict, textTokenCache);
    const entities = [place, client].filter((e): e is Phrase => e != null);
    const tokens = kindTokensFor(task.text, entities);
    const surfaceDate =
      task.surface_date && /^\d{4}-\d{2}-\d{2}$/.test(task.surface_date)
        ? task.surface_date
        : null;

    const member: KindMember = {
      id: task.id,
      text: task.text,
      completedAt,
      completedMs: Date.parse(completedAt),
      createdMs,
      parts,
      durationMins: duration,
      spanMins,
      estimateMins: estimate,
      surfaceDate,
      intendedTime: task.intended_time ?? null,
      placeKey: place?.key ?? null,
      clientKey: client?.key ?? null,
      tokens,
    };
    kindMembers.push(member);

    if (place) {
      addEntitySample('place', place.key, place.key, {
        id: task.id,
        source: 'task',
        text: task.text,
        when: completedAt,
        durationMins: duration,
        estimateMins: estimate,
        parts,
      });
    }
    if (client) {
      addEntitySample('client', client.key, client.key, {
        id: task.id,
        source: 'task',
        text: task.text,
        when: completedAt,
        durationMins: duration,
        estimateMins: estimate,
        parts,
      });
    }
  }

  const meetingGroups = new Map<string, MeetingSample[]>();

  for (const meeting of liveMeetings) {
    const when = meetingWhen(meeting);
    if (!when) continue;
    const parts = zonedParts(when, timeZone);
    if (!parts) continue;
    const duration =
      typeof meeting.duration_mins === 'number' && meeting.duration_mins > 0
        ? meeting.duration_mins
        : null;
    const kindLabel = MEETING_KIND_LABELS[String(meeting.kind ?? 'meeting')] ?? 'meetings';
    const sample: MeetingSample = {
      id: meeting.id,
      text: meeting.text,
      kindLabel,
      when,
      parts,
      durationMins: duration,
    };
    const list = meetingGroups.get(kindLabel) ?? [];
    list.push(sample);
    meetingGroups.set(kindLabel, list);

    const place = resolvePlace(meeting.text, meeting.location_text, meeting.job_id, jobsById, dict, textTokenCache);
    const client = resolveClient(meeting.text, meeting.job_id, jobsById, dict, textTokenCache);
    if (place) {
      addEntitySample('place', place.key, place.key, {
        id: meeting.id,
        source: 'meeting',
        text: meeting.text,
        when,
        durationMins: duration,
        estimateMins: null,
        parts,
      });
    }
    if (client) {
      addEntitySample('client', client.key, client.key, {
        id: meeting.id,
        source: 'meeting',
        text: meeting.text,
        when,
        durationMins: duration,
        estimateMins: null,
        parts,
      });
    }
  }

  const groups = groupKinds(kindMembers);
  const candidates: Candidate[] = [];
  const waiting: string[] = [];
  const overallMedian = median(allDurations);
  const predictions = input.predictions ?? [];
  const kindTokenForText = (text: string): Set<string> => {
    const place = resolvePlace(text, null, null, jobsById, dict, textTokenCache);
    const client = resolveClient(text, null, jobsById, dict, textTokenCache);
    return kindTokensFor(text, [place, client].filter((e): e is Phrase => e != null));
  };

  for (const group of groups) {
    const durationResult = buildDurationCandidate(group, ctx);
    let durationCandidate = durationResult.candidate;
    const measuredTimed = group.members.filter((m) => m.durationMins != null).length;
    if (!durationCandidate) {
      if (measuredTimed < MIN_DURATION_SAMPLES) {
        // Timers were not used: fall back to same-day add-to-done span.
        const spanResult = buildSpanDurationCandidate(group, ctx);
        if (spanResult.candidate) durationCandidate = spanResult.candidate;
        else if (spanResult.waiting) waiting.push(spanResult.waiting);
        else if (durationResult.waiting) waiting.push(durationResult.waiting);
      } else if (durationResult.waiting) {
        waiting.push(durationResult.waiting);
      }
    }
    if (!durationCandidate && measuredTimed < MIN_DURATION_SAMPLES) {
      durationCandidate = buildPredictionDurationCandidate(group, predictions, kindTokenForText, ctx);
    }
    if (durationCandidate) candidates.push(durationCandidate);

    const weekdayResult = buildWeekdayCandidate(group, allDoneParts, ctx);
    if (weekdayResult.candidate) {
      candidates.push(weekdayResult.candidate);
    } else {
      if (weekdayResult.waiting) waiting.push(weekdayResult.waiting);
      const timeResult = buildTimeOfDayCandidate(group, ctx);
      if (timeResult.candidate) candidates.push(timeResult.candidate);
      else if (timeResult.waiting) waiting.push(timeResult.waiting);
    }

    const carryResult = buildCarryCandidate(group, allDoneParts, ctx);
    if (carryResult.candidate) candidates.push(carryResult.candidate);
    else if (carryResult.waiting) waiting.push(carryResult.waiting);
  }

  for (const [placeKey, bucket] of placeSamples.entries()) {
    const placeResult = buildPlaceDurationCandidate(
      bucket.entityKind,
      placeKey.replace(/^place:|^client:/, ''),
      bucket.label,
      bucket.samples,
      { ...ctx, overallMedian }
    );
    if (placeResult.candidate) candidates.push(placeResult.candidate);
    else if (placeResult.waiting) waiting.push(placeResult.waiting);

    const dayResult = buildPlaceDayCandidate(
      bucket.entityKind,
      placeKey.replace(/^place:|^client:/, ''),
      bucket.label,
      bucket.samples,
      allDoneParts,
      ctx
    );
    if (dayResult.candidate) candidates.push(dayResult.candidate);
    else if (dayResult.waiting) waiting.push(dayResult.waiting);
  }

  for (const [kindLabel, samples] of meetingGroups.entries()) {
    const result = buildMeetingSlotCandidate(kindLabel, samples, allDoneParts, ctx);
    if (result.candidate) candidates.push(result.candidate);
    else if (result.waiting) waiting.push(result.waiting);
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
  const top = selectTop(ranked, appliedIds);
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

  // Only meaningful near-misses: strong rhythms whose newest evidence has gone
  // stale. Never count-teasing like "has 2 timed tasks, needs 3".
  const uniqueWaiting = [...new Set(waiting)].slice(0, 3);

  return {
    patterns,
    archive,
    waiting: uniqueWaiting,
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
