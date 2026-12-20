/**
 * Shared New Zealand date and time phrase resolution for Capture and MCP.
 *
 * One deterministic parser resolves the phrases people actually say and type:
 * "tomorrow arvo", "Thursday week", "the 12th", "end of the month",
 * "after smoko", "Monday morning", "in a fortnight", "before the 20th".
 *
 * Rules:
 * - Never invent a date or clock the speaker did not give.
 * - A vague phrase ("next week some time") stays vague and resolves to no date.
 * - Only resolved values are returned; the original span is always kept.
 */

export type NzTemporalKind =
  | 'today'
  | 'tomorrow'
  | 'yesterday'
  | 'weekday'
  | 'relative_day'
  | 'relative_week'
  | 'time_of_day'
  | 'clock_time'
  | 'deadline'
  | 'vague'
  | 'unknown';

export type NzTemporalMention = {
  /** Exact source text, including any date preposition like "by Friday". */
  raw: string;
  start: number;
  end: number;
  date: string | null;
  /** HH:mm clock, or null. */
  time: string | null;
  kind: NzTemporalKind;
  relation?: 'on' | 'by' | 'before' | 'after' | 'sometime';
  confidence: 'high' | 'medium' | 'low';
};

const WEEKDAYS: Record<string, number> = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
};

const DAY_PART_TIMES: Record<string, string> = {
  morning: '09:00',
  afternoon: '15:00',
  arvo: '15:00',
  evening: '18:00',
  night: '18:00',
};

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
};

function parseIso(iso: string): { y: number; m: number; d: number } {
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m, d };
}

function iso(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function addDays(todayIso: string, days: number): string {
  const { y, m, d } = parseIso(todayIso);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return iso(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

function dayOfWeek(todayIso: string): number {
  const { y, m, d } = parseIso(todayIso);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function addMonthsClamped(todayIso: string, months: number): string {
  const { y, m, d } = parseIso(todayIso);
  const targetIndex = (m - 1) + months;
  const ty = y + Math.floor(targetIndex / 12);
  const tm = ((targetIndex % 12) + 12) % 12 + 1;
  const td = Math.min(d, daysInMonth(ty, tm));
  return iso(ty, tm, td);
}

/** Monday-based offset inside a Monday–Sunday week. */
function mondayOffset(dow: number): number {
  return (dow + 6) % 7;
}

/** The following calendar week's weekday (Monday–Sunday). */
export function nextCalendarWeekWeekday(todayIso: string, targetDow: number): string {
  const dow = dayOfWeek(todayIso);
  const daysToNextMonday = ((8 - dow) % 7) || 7;
  const offset = mondayOffset(targetDow);
  return addDays(todayIso, daysToNextMonday + offset);
}

/** The next occurrence of a weekday, including today. */
export function upcomingWeekday(todayIso: string, targetDow: number): string {
  const delta = (targetDow - dayOfWeek(todayIso) + 7) % 7;
  return addDays(todayIso, delta);
}

/** Resolve "the 12th" to the next matching calendar day. */
export function resolveDayOfMonth(
  todayIso: string,
  day: number,
  mode: 'on' | 'by' | 'before' = 'on',
): string | null {
  if (!Number.isInteger(day) || day < 1 || day > 31) return null;
  const { y, m, d } = parseIso(todayIso);
  const needsFutureMonth =
    day < d ||
    (mode === 'before' && day <= d);
  for (let step = needsFutureMonth ? 1 : 0; step <= 24; step += 1) {
    const index = (m - 1) + step;
    const ty = y + Math.floor(index / 12);
    const tm = ((index % 12) + 12) % 12 + 1;
    if (day <= daysInMonth(ty, tm)) return iso(ty, tm, day);
  }
  return null;
}

/** Last day of the current month, or of next month. */
export function endOfMonth(todayIso: string, next = false): string {
  const { y, m } = parseIso(todayIso);
  const index = (m - 1) + (next ? 1 : 0);
  const ty = y + Math.floor(index / 12);
  const tm = ((index % 12) + 12) % 12 + 1;
  return iso(ty, tm, daysInMonth(ty, tm));
}

function nextMonday(todayIso: string): string {
  const dow = dayOfWeek(todayIso);
  return addDays(todayIso, ((8 - dow) % 7) || 7);
}

function nextFriday(todayIso: string): string {
  return upcomingWeekday(todayIso, 5);
}

type Candidate = { start: number; end: number; mention: NzTemporalMention };

function push(
  out: Candidate[],
  source: string,
  match: RegExpExecArray,
  data: Omit<NzTemporalMention, 'raw' | 'start' | 'end'>,
): void {
  // Keep the source casing in `raw`; consumers that compare lower-case can
  // lower-case it themselves. Dates/times are already resolved.
  const end = match.index + match[0].length;
  out.push({
    start: match.index,
    end,
    mention: {
      raw: source.slice(match.index, end),
      start: match.index,
      end,
      ...data,
    },
  });
}

function relationOf(prefix: string | undefined): 'on' | 'by' | 'before' | 'after' | undefined {
  if (!prefix) return undefined;
  const value = prefix.trim().toLowerCase();
  if (value === 'by' || value === 'no later than') return 'by';
  if (value === 'before' || value === 'until') return 'before';
  if (value === 'after') return 'after';
  if (value === 'on' || value === 'for') return 'on';
  return undefined;
}

function group(match: RegExpExecArray, index: number): string | undefined {
  const value = match[index];
  return value && value.trim() ? value.trim() : undefined;
}

/**
 * Find every known date/time phrase in text. Overlapping candidates keep the
 * longest, most specific phrase ("tomorrow arvo" over "tomorrow").
 */
export function findNzDateTimes(text: string, todayIso: string): NzTemporalMention[] {
  if (!text.trim()) return [];
  const candidates: Candidate[] = [];
  const today = todayIso;

  // ── Vague phrases first so they win over a precise-looking substring ──
  for (const match of text.matchAll(/\b(?:some\s*time\s+next\s+week|next\s+week\s+some\s*time|early\s+next\s+week)\b/gi)) {
    push(candidates, text, match, {
      date: null, time: null, kind: 'vague', relation: 'sometime', confidence: 'low',
    });
  }

  // ── Relative day phrases ────────────────────────────────────────────────
  for (const match of text.matchAll(/\b(?:(by|before|until|no\s+later\s+than|on|for)\s+)?(?:the\s+)?day\s+after\s+tomorrow\b/gi)) {
    const prefix = group(match, 1);
    const relation = relationOf(prefix);
    push(candidates, text, match, {
      date: addDays(today, 2), time: null,
      kind: relation === 'by' || relation === 'before' ? 'deadline' : 'relative_day',
      ...(relation ? { relation } : {}),
      confidence: 'high',
    });
  }
  for (const match of text.matchAll(/\b(?:(by|before|until|no\s+later\s+than|on|for)\s+)?(?:(some\s*time)\s+)?(tomorrow|today|tonight)(?:\s+(arvo|morning|afternoon|evening|night))?\b/gi)) {
    const day = (group(match, 3) ?? '').toLowerCase();
    const part = group(match, 4)?.toLowerCase();
    const vague = !!group(match, 2);
    const date = day === 'tomorrow' ? addDays(today, 1) : today;
    const relation = vague ? 'sometime' : relationOf(group(match, 1));
    // "sometime tomorrow afternoon" gives a day, not a fixed 15:00 clock.
    const time = vague ? null : part ? DAY_PART_TIMES[part] : day === 'tonight' ? '18:00' : null;
    const kind: NzTemporalKind = relation === 'by' || relation === 'before'
      ? 'deadline'
      : day === 'tomorrow' ? 'tomorrow' : day === 'today' ? 'today' : 'time_of_day';
    push(candidates, text, match, {
      date, time, kind,
      ...(relation ? { relation } : {}),
      confidence: 'high',
    });
  }
  for (const match of text.matchAll(/\b(?:(by|before|until|no\s+later\s+than|on|for)\s+)?yesterday\b/gi)) {
    const prefix = group(match, 1);
    push(candidates, text, match, {
      date: addDays(today, -1), time: null, kind: 'yesterday',
      ...(prefix ? { relation: relationOf(prefix) } : {}),
      confidence: 'high',
    });
  }

  // ── Day-part phrases on their own ───────────────────────────────────────
  for (const match of text.matchAll(/\b(?:(by|before|in\s+the)\s+)?(this\s+(?:morning|afternoon|evening)|this\s+arvo|after\s+smoko)\b/gi)) {
    const rawLower = match[0].toLowerCase();
    const prefix = group(match, 1);
    if (rawLower.includes('after smoko')) {
      push(candidates, text, match, {
        date: today, time: '10:00', kind: 'time_of_day', confidence: 'high',
      });
      continue;
    }
    const part = rawLower.match(/morning|afternoon|evening|arvo/)?.[0] ?? 'afternoon';
    const relation = relationOf(prefix);
    push(candidates, text, match, {
      date: today,
      time: DAY_PART_TIMES[part],
      kind: relation === 'by' || relation === 'before' ? 'deadline' : 'time_of_day',
      ...(relation ? { relation } : {}),
      confidence: 'high',
    });
  }
  // A bare "arvo" is a period only, not a date. "this arvo" was handled above.
  for (const match of text.matchAll(/(?<!\bthis\s+)\barvo\b/gi)) {
    push(candidates, text, match, {
      date: null, time: '15:00', kind: 'time_of_day', confidence: 'medium',
    });
  }

  // ── Week / month phrases ────────────────────────────────────────────────
  for (const match of text.matchAll(/\b(?:(by|before|until|no\s+later\s+than|sometime|some\s+time)\s+)?(?:end\s+of\s+(next\s+)?(?:the\s+)?(week|month)|before\s+the\s+weekend)\b/gi)) {
    const rawLower = match[0].toLowerCase();
    if (rawLower.includes('weekend')) {
      push(candidates, text, match, {
        date: nextFriday(today), time: null, kind: 'deadline',
        relation: 'before', confidence: 'medium',
      });
      continue;
    }
    const unit = (group(match, 3) ?? 'week').toLowerCase();
    const next = !!group(match, 2) || /\bnext\s+/.test(rawLower);
    const date = unit === 'month' ? endOfMonth(today, next) : nextFriday(today);
    const relation = relationOf(group(match, 1));
    push(candidates, text, match, {
      date, time: null,
      kind: unit === 'month' || relation === 'by' || relation === 'before' ? 'deadline' : 'relative_week',
      ...(relation ? { relation } : {}),
      confidence: 'medium',
    });
  }
  for (const match of text.matchAll(/\b(?:(by|before|until|no\s+later\s+than|on|for|in)\s+)?(next\s+(?:week|month)|this\s+week|early\s+next\s+week)(?:'s|’s)?\b/gi)) {
    const phrase = (group(match, 2) ?? '').toLowerCase();
    const relation = relationOf(group(match, 1));
    if (/next\s+month/.test(phrase) || /this\s+week/.test(phrase)) {
      // A whole month or current week has no single day. Keep it vague.
      push(candidates, text, match, {
        date: null, time: null, kind: 'vague', relation: 'sometime', confidence: 'low',
      });
      continue;
    }
    push(candidates, text, match, {
      date: nextMonday(today), time: null, kind: 'relative_week',
      ...(relation ? { relation } : {}),
      confidence: /early/.test(phrase) ? 'low' : 'medium',
    });
  }
  // Past relative phrases, e.g. "3 weeks ago" or "two days ago".
  // Used for honest "since when" waits; never guessed from a vague span.
  for (const match of text.matchAll(/\b(a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d{1,2})\s+(days?|weeks?|months?)\s+ago\b/gi)) {
    const amountRaw = (group(match, 1) ?? '').toLowerCase();
    const amount = NUMBER_WORDS[amountRaw] ?? Number(amountRaw);
    if (!Number.isFinite(amount) || amount < 1) continue;
    const unit = (group(match, 2) ?? '').toLowerCase();
    const date = unit.startsWith('day')
      ? addDays(today, -amount)
      : unit.startsWith('week')
        ? addDays(today, -amount * 7)
        : addMonthsClamped(today, -amount);
    push(candidates, text, match, {
      date, time: null, kind: 'relative_day', confidence: 'high',
    });
  }
  for (const match of text.matchAll(/\b(?:(by|before|until|no\s+later\s+than|on|for|in)\s+)?(?:in\s+)?(a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d{1,2})\s+(days?|weeks?|months?)(?:\s+time)?\b/gi)) {
    const rawLower = match[0].toLowerCase();
    if (!/\bin\b/.test(rawLower)) continue;
    const amountRaw = (group(match, 2) ?? '').toLowerCase();
    const amount = NUMBER_WORDS[amountRaw] ?? Number(amountRaw);
    if (!Number.isFinite(amount) || amount < 1) continue;
    const unit = (group(match, 3) ?? '').toLowerCase();
    const date = unit.startsWith('day')
      ? addDays(today, amount)
      : unit.startsWith('week')
        ? addDays(today, amount * 7)
        : addMonthsClamped(today, amount);
    const relation = relationOf(group(match, 1));
    push(candidates, text, match, {
      date, time: null, kind: relation ? 'deadline' : 'relative_day',
      ...(relation ? { relation } : {}),
      confidence: 'high',
    });
  }
  for (const match of text.matchAll(/\b(?:(by|before|until|no\s+later\s+than|on|for|in)\s+)?(?:in\s+)?(?:a\s+)?fortnight(?:'s|’s)?(?:\s+time)?\b/gi)) {
    const rawLower = match[0].toLowerCase();
    if (!/\bin\b/.test(rawLower) && !/\bfor\b/.test(rawLower) && !/\bby\b/.test(rawLower) && !/\bbefore\b/.test(rawLower)) continue;
    const relation = relationOf(group(match, 1));
    push(candidates, text, match, {
      date: addDays(today, 14), time: null, kind: relation ? 'deadline' : 'relative_day',
      ...(relation ? { relation } : {}),
      confidence: 'high',
    });
  }

  // ── Weekday phrases: "next Tuesday", "this Friday", "Thursday week",
  // "Monday morning", and plain weekdays ────────────────────────────────
  const weekdayNames = 'sunday|sun|monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thur|thu|friday|fri|saturday|sat';
  for (const match of text.matchAll(new RegExp(
    String.raw`\b(?:(by|before|until|no\s+later\s+than|on|for)\s+)?(?:(next|this)\s+)?(${weekdayNames})(?:\s+(morning|afternoon|evening|arvo|night))?(?:\s+(week))?\b`,
    'gi',
  ))) {
    const weekday = (group(match, 3) ?? '').toLowerCase();
    const target = WEEKDAYS[weekday];
    if (target === undefined) continue;
    const modifier = group(match, 2)?.toLowerCase();
    const weekWord = !!group(match, 5);
    const part = group(match, 4)?.toLowerCase();
    const relation = relationOf(group(match, 1));
    // "Monday week" and "next Monday" both mean the following calendar week.
    const date = modifier === 'next' || weekWord
      ? nextCalendarWeekWeekday(today, target)
      : upcomingWeekday(today, target);
    const time = part ? DAY_PART_TIMES[part] : null;
    const kind: NzTemporalKind = relation === 'by' || relation === 'before'
      ? 'deadline'
      : modifier === 'next' || weekWord ? 'relative_week' : 'weekday';
    push(candidates, text, match, {
      date, time, kind,
      ...(relation ? { relation } : {}),
      confidence: relation || modifier === 'next' || weekWord ? 'high' : 'medium',
    });
  }

  // ── Calendar day: "the 12th", "on the 12th", "before the 20th" ─────────
  for (const match of text.matchAll(/\b(?:(by|before|until|no\s+later\s+than|on|for)\s+)?(the\s+)?(\d{1,2})(st|nd|rd|th)\b(?!\s+(?:street|st|road|rd|avenue|ave|drive|lane|place|terrace|way|crescent|coat|layer|time|round|step|stage|job|pipe|sheet|panel|page|row|floor|item|bottle|box|bag|fix|phase|shift)\b)/gi)) {
    // Require "the" or an explicit date preposition so bare "1st job" or
    // "3rd coat" is not treated as a calendar date.
    const prefix = group(match, 1);
    if (!group(match, 2) && !prefix) continue;
    const day = Number(group(match, 3));
    const relation = relationOf(prefix);
    const mode = relation === 'before' ? 'before' : relation === 'by' ? 'by' : 'on';
    const date = resolveDayOfMonth(today, day, mode);
    if (!date) continue;
    push(candidates, text, match, {
      date, time: null,
      kind: relation === 'by' || relation === 'before' ? 'deadline' : 'relative_day',
      ...(relation ? { relation } : {}),
      confidence: 'medium',
    });
  }

  // ── Time-only phrases ───────────────────────────────────────────────────
  for (const match of text.matchAll(/\b(?:(by|before)\s+)?(?:after|before)\s+(?:lunch|smoko|work)\b/gi)) {
    const prefix = group(match, 1);
    push(candidates, text, match, {
      date: null, time: null, kind: 'time_of_day',
      ...(prefix ? { relation: relationOf(prefix) } : {}),
      confidence: 'medium',
    });
  }
  for (const match of text.matchAll(/\b(?:first\s+thing|end\s+of\s+(?:the\s+)?(?:day|shift)|before\s+knock[\s-]?off)\b/gi)) {
    push(candidates, text, match, {
      date: null, time: null, kind: 'time_of_day', confidence: 'medium',
    });
  }

  // Choose non-overlapping candidates, longest span first (ties: earliest).
  candidates.sort((a, b) =>
    (b.end - b.start) - (a.end - a.start) || a.start - b.start
  );
  const chosen: Candidate[] = [];
  for (const candidate of candidates) {
    const overlaps = chosen.some((other) =>
      candidate.start < other.end && candidate.end > other.start
    );
    if (overlaps) continue;
    chosen.push(candidate);
  }
  chosen.sort((a, b) => a.start - b.start);
  return chosen.map((item) => item.mention);
}

/** Remove resolved/vague temporal phrases from a title when the date was applied. */
export function stripNzTemporalPhrases(
  title: string,
  mentions: readonly NzTemporalMention[],
  options?: { includeVague?: boolean; includeTimeOnly?: boolean },
): string {
  const active = mentions
    .filter((mention) =>
      mention.date || mention.time ||
      (options?.includeVague && mention.kind === 'vague') ||
      (options?.includeTimeOnly && mention.kind === 'time_of_day')
    )
    .filter((mention) => mention.raw && mention.raw.trim().length > 0)
    .sort((a, b) => b.raw.length - a.raw.length);
  let out = title;
  for (const mention of active) {
    // Remove every occurrence of the exact phrase in the title. Use word
    // boundaries where the phrase starts/ends with word characters.
    const escaped = mention.raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    out = out.replace(new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`, 'giu'), '$1 ');
  }
  return out
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\b(?:for|on|at|by|before|in)\s*$/i, '')
    .replace(/[\s,.;:!?]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Helpers shared by MCP and tests. */
export const nzDateTimeHelpers = {
  addDays,
  upcomingWeekday,
  nextCalendarWeekWeekday,
  resolveDayOfMonth,
  endOfMonth,
  nextMonday,
  nextFriday,
};
