/**
 * Learned time phrases.
 *
 * When the person fixes a time on a review card, the words he used and the
 * time he chose become one rule: "after smoko" → 10:00. The next capture that
 * contains those words gets that time, and the rule is listed where he can
 * remove it.
 *
 * Deterministic and local: no clock, no network, no guessing. A phrase only
 * applies when it appears as whole words in the capture.
 */

export type LearnedTimePhrase = {
  /** The words the person said, as stored. */
  phrase: string;
  /** `HH:mm`. */
  time: string;
};

export const MAX_LEARNED_TIME_PHRASES = 100;

export function normalizeTimePhrase(value: string): string {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^\p{L}\p{N}'\s-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function validClock(value: string): string | null {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/** Add or replace one rule. The newest time for the same words wins. */
export function learnTimePhrase(
  entries: readonly LearnedTimePhrase[],
  input: { phrase: string; time: string },
): LearnedTimePhrase[] {
  const phrase = normalizeTimePhrase(input.phrase);
  const time = validClock(input.time);
  if (!phrase || !time) return [...entries];
  const kept = entries.filter((entry) => normalizeTimePhrase(entry.phrase) !== phrase);
  return [...kept, { phrase: input.phrase.trim(), time }].slice(-MAX_LEARNED_TIME_PHRASES);
}

export function removeTimePhrase(
  entries: readonly LearnedTimePhrase[],
  phrase: string,
): LearnedTimePhrase[] {
  const key = normalizeTimePhrase(phrase);
  return entries.filter((entry) => normalizeTimePhrase(entry.phrase) !== key);
}

/**
 * Find the longest learned phrase that appears in the text.
 * Whole words only, so "arvo" never matches inside another word.
 */
const STORAGE_PREFIX = 'dokkit:captureTimePhrases:';

function storageKey(userId: string): string {
  return `${STORAGE_PREFIX}${userId || 'anon'}`;
}

/** Local, best-effort. A missing store simply means no learned time phrases. */
export function loadLearnedTimePhrases(userId: string): LearnedTimePhrase[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((entry) => {
      if (!entry || typeof entry !== 'object') return [];
      const { phrase, time } = entry as Record<string, unknown>;
      if (typeof phrase !== 'string' || typeof time !== 'string') return [];
      const clock = validClock(time);
      if (!phrase.trim() || !clock) return [];
      return [{ phrase: phrase.trim(), time: clock }];
    });
  } catch {
    return [];
  }
}

export function saveLearnedTimePhrases(
  userId: string,
  entries: readonly LearnedTimePhrase[],
): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(storageKey(userId), JSON.stringify(entries));
  } catch {
    // Quota or private mode: learning stays in memory for this session.
  }
}

export function findLearnedTimePhrase(
  text: string,
  entries: readonly LearnedTimePhrase[] | null | undefined,
): LearnedTimePhrase | null {
  if (!entries?.length || !text.trim()) return null;
  const haystack = ` ${normalizeTimePhrase(text)} `;
  const sorted = [...entries].sort(
    (left, right) => normalizeTimePhrase(right.phrase).length - normalizeTimePhrase(left.phrase).length,
  );
  for (const entry of sorted) {
    const phrase = normalizeTimePhrase(entry.phrase);
    if (!phrase) continue;
    if (haystack.includes(` ${phrase} `)) return entry;
  }
  return null;
}
