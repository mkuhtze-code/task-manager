/**
 * Loose time phrases for Capture.
 *
 * A trades day is spoken in loose time: "first thing", "this arvo", "end of the
 * day". These are period hints, not appointments. A hint becomes a clock only
 * when the person's own work hours supply one. Without work hours the clock
 * stays empty: Dokkit never invents a time the person did not say.
 *
 * Deterministic: no clock, no network, no randomness.
 */

export type CaptureSchedule = {
  /** `user_settings.work_start`, for example "07:30". */
  workStart?: string | null;
  /** `user_settings.work_end`, for example "16:30". */
  workEnd?: string | null;
};

export type LooseTimePeriod = 'start' | 'afternoon' | 'end';

export type LooseTimeMatch = {
  /** The words the person said. */
  raw: string;
  period: LooseTimePeriod;
  /** `HH:mm`, or null when no work hours are known. */
  clock: string | null;
};

/** Accept "7:30", "07:30", "07:30:00". Reject anything that is not a clock. */
export function normalizeClock(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = String(value).trim().match(/^(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return null;
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

type LooseRule = {
  pattern: RegExp;
  period: LooseTimePeriod;
  clock?: string;
  schedule?: 'start' | 'end';
};

/**
 * Only phrases that the shared speech normaliser does not already resolve.
 * Morning, midday, afternoon, evening, smoko and "end of the week" keep their
 * existing deterministic handling.
 */
const LOOSE_RULES: LooseRule[] = [
  {
    pattern: /\bfirst\s+thing(?:\s+in\s+the\s+morning)?\b/i,
    period: 'start',
    schedule: 'start',
  },
  {
    pattern: /\b(?:end\s+of\s+(?:the\s+)?(?:day|shift)|before\s+knock[\s-]?off|knock[\s-]?off)\b/i,
    period: 'end',
    schedule: 'end',
  },
  {
    pattern: /\b(?:this\s+)?arvo\b/i,
    period: 'afternoon',
    clock: '15:00',
  },
];

export function findLooseTime(
  text: string,
  schedule?: CaptureSchedule | null,
): LooseTimeMatch | null {
  if (!text.trim()) return null;
  for (const rule of LOOSE_RULES) {
    const match = text.match(rule.pattern);
    if (!match) continue;
    const clock = rule.clock
      ? rule.clock
      : normalizeClock(rule.schedule === 'start' ? schedule?.workStart : schedule?.workEnd);
    return { raw: match[0], period: rule.period, clock };
  }
  return null;
}

/** True when the phrase names a part of the working day, with or without a clock. */
export function hasLooseTime(text: string): boolean {
  return findLooseTime(text) !== null;
}

/** "this arvo" is today. A bare "arvo" is a period, not a date. */
export function looseTimeImpliesToday(text: string): boolean {
  return /\bthis\s+arvo\b/i.test(text);
}
