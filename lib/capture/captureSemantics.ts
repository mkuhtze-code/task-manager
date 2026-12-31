import type { CaptureTimeRole } from './timeRole';
import { extractEncounterConditionText } from '@/lib/speech/semantic/conditions';

export type CaptureEstimate = { text: string; estimateMins?: number };

/** A leading all-caps capture label such as "ZZ TEST" or "MCP-TEST-DEC20". */
export function captureLabelPrefix(value: string): string | null {
  const match = value.match(/^((?:[A-Z][A-Z0-9]{1,})(?:[- \t]+[A-Z0-9]{2,}){0,3})(?:[ \t]*[-–—:][ \t]*|[ \t]+)(?=\S)/);
  if (!match) return null;
  const prefix = match[1].trim();
  if (!prefix) return null;
  return prefix;
}

/** Split a leading capture label from the words that follow it. */
export function stripCaptureLabelPrefix(value: string): { prefix: string | null; text: string } {
  const prefix = captureLabelPrefix(value);
  if (!prefix) return { prefix: null, text: value };
  const index = value.indexOf(prefix) + prefix.length;
  return {
    prefix,
    text: value.slice(index).replace(/^[ \t]*[-–—:][ \t]*/, '').trim(),
  };
}

/** True when the whole value is only a capture label, with no action or detail. */
export function isCaptureLabelOnly(value: string): boolean {
  const cleaned = value.trim().replace(/[.,;:!?]+$/g, '').trim();
  if (!cleaned) return false;
  return /^(?:[A-Z][A-Z0-9]{1,})(?:[- \t]+[A-Z0-9]{2,}){0,4}$/.test(cleaned);
}

const STREET_TYPE = '(?:Road|Rd|Street|St|Avenue|Ave|Drive|Dr|Lane|Ln|Terrace|Tce|Crescent|Cres|Place|Pl|Way|Highway|Hwy)';
// A unit letter may follow the street number ("5a", "146b"). Street names are
// matched in any case because people often type in lower case, and trailing
// time words such as "today" are never part of the suburb.
const STREET_PLACE_WORD = `(?!(?:today|tomorrow|tonight|this|next|the|and|at|on|in|for|by|from|with|morning|afternoon|evening)\\b)[\\p{L}][\\p{L}'’.-]*`;
const STREET_ADDRESS_RE = new RegExp(`\\b\\d{1,5}[a-z]?\\s+(?:${STREET_PLACE_WORD}\\s+){1,4}${STREET_TYPE}\\b(?:,\\s*${STREET_PLACE_WORD}(?:\\s+${STREET_PLACE_WORD}){0,2})?`, 'iu');

/** Explicit street address in the owner's words, independent of a saved place. */
export function extractExplicitStreetAddress(value: string): string | null {
  const match = value.match(STREET_ADDRESS_RE);
  return match ? match[0].replace(/[.,;:]+$/, '').trim() : null;
}

/** Tidy a stated place into readable title case without changing its words. */
export function formatCaptureStreetAddress(value: string | null | undefined): string | null {
  if (!value) return null;
  const tidied = value.trim().replace(/\s+/g, ' ').replace(/\s*,\s*/g, ', ');
  if (!tidied) return null;
  return tidied.replace(/(^|[\s,])([a-z])/g, (_whole, lead: string, letter: string) => `${lead}${letter.toLocaleUpperCase()}`);
}

export function isExplicitStreetAddress(value: string): boolean {
  return extractExplicitStreetAddress(value) !== null;
}

/**
 * Resolve an ambiguous bare clock the way a working day is spoken in NZ:
 * "at 4:30 tomorrow" is 16:30, not 04:30, unless am/pm was stated.
 */
export function normalizeCaptureAmbiguousClock(text: string, clock: string | null | undefined): string | null {
  if (!clock) return null;
  const match = clock.match(/^(\d{2}):(\d{2})$/);
  if (!match) return clock;
  const hour = Number(match[1]);
  if (hour < 1 || hour > 7) return clock;
  const source = text.toLocaleLowerCase();
  // Only adjust a clock the speaker actually stated as digits. A clock inferred
  // from work hours ("first thing" -> 06:30) must keep the user's own schedule.
  if (!new RegExp(`(?:^|[^\\d])0?${hour}(?::${match[2]})?\\b`, 'i').test(source)) return clock;
  const hourPattern = new RegExp(`(?:^|[^\\d])0?${hour}(?::${match[2]})?\\s*(a\\.?m\\.?|p\\.?m\\.?)`, 'i');
  const explicit = source.match(hourPattern);
  if (explicit?.[1]?.toLocaleLowerCase().startsWith('a')) return clock;
  if (explicit?.[1]?.toLocaleLowerCase().startsWith('p')) {
    return `${String(hour + 12).padStart(2, '0')}:${match[2]}`;
  }
  return `${String(hour + 12).padStart(2, '0')}:${match[2]}`;
}

/** Remove reminder phrasing from an action label without changing the user's source text. */
export function stripCaptureReminderLead(value: string): string {
  return value
    .replace(/^\s*remind\s+me\s+(?:to\s+)?/i, '')
    .replace(/^\s*remind\s+(?=(?:call|email|message|text|ask|check|follow\s+up|order|book|collect|pick\s+up|send|pay|confirm|chase)\b)/i, '')
    .trim();
}

/** Pull a stated effort estimate out of a capture title without guessing one. */
export function extractCaptureEstimate(value: string): CaptureEstimate {
  const match = value.match(/\b(?:about|around|approximately|approx\.?\s*)?\s*(\d+(?:\.\d+)?)\s*(hours?|hrs?|hr\b|minutes?|mins?|min\b)\b/i);
  if (!match) return { text: value.trim() };
  const unit = match[2].toLocaleLowerCase();
  const estimateMins = Math.round(Number(match[1]) * (/^(?:hours?|hrs?|hr\b)/.test(unit) ? 60 : 1));
  if (!Number.isFinite(estimateMins) || estimateMins <= 0) return { text: value.trim() };
  const start = match.index ?? 0;
  const text = value.slice(0, start) + value.slice(start + match[0].length);
  return { text: text.replace(/\s{2,}/g, ' ').replace(/\s+([,.;:])/g, '$1').replace(/[.,;:]+$/, '').trim(), estimateMins };
}

function nextWeekMonday(today: string): string {
  const date = new Date(today + 'T00:00:00Z');
  const day = date.getUTCDay();
  const daysUntilNextMonday = ((8 - day) % 7) || 7;
  date.setUTCDate(date.getUTCDate() + daysUntilNextMonday);
  return date.toISOString().slice(0, 10);
}

function nextFriday(today: string): string {
  const date = new Date(today + 'T00:00:00Z');
  const day = date.getUTCDay();
  const daysUntilFriday = (5 - day + 7) % 7 || 7;
  date.setUTCDate(date.getUTCDate() + daysUntilFriday);
  return date.toISOString().slice(0, 10);
}

export function resolveCaptureDueDate(text: string, parsedDate: string | null | undefined, today: string): string | null {
  if (extractEncounterConditionText(text)) return null;
  if (parsedDate) return parsedDate;
  // A vague period phrase must never be turned into an invented date.
  if (/\b(?:some\s*time\s+next\s+week|next\s+week\s+some\s*time|early\s+next\s+week|next\s+month|this\s+week)\b/i.test(text)) return null;
  if (/\bnext\s+week(?:'s)?\b/i.test(text)) return nextWeekMonday(today);
  if (/\bbefore\s+the\s+weekend\b/i.test(text)) return nextFriday(today);
  return null;
}

export function captureSchedulingFields(args: { timeRole: CaptureTimeRole; date: string | null | undefined; bookingAsAct?: boolean }): { surfaceDate: string | null; dueDate: string | null } {
  const date = args.date || null;
  if (args.bookingAsAct || args.timeRole === 'conditional') return { surfaceDate: null, dueDate: null };
  if (args.timeRole === 'deadline' || args.timeRole === 'act') return { surfaceDate: null, dueDate: date };
  if (args.timeRole === 'event' || args.timeRole === 'arrival') return { surfaceDate: date, dueDate: null };
  return { surfaceDate: date, dueDate: null };
}

/** Conservative deterministic candidate for explicit user-named places in review. */
export function extractCapturePlaceCandidate(value: string): string | null {
  const street = extractExplicitStreetAddress(value);
  if (street) return street;
  const address = value.match(/\b(?:at|from|near|outside|inside)\s+(\d{1,5}\s+\p{Lu}[\p{L}'’.-]*(?:\s+\p{Lu}[\p{L}'’.-]*){0,3}\s+(?:[Rr]oad|[Rr]d|[Ss]treet|[Ss]t|[Aa]venue|[Aa]ve|[Dd]rive|[Dd]r|[Ll]ane|[Ll]n|[Tt]errace|[Tt]ce|[Cc]rescent|[Cc]res|[Pp]lace|[Pp]l|[Ww]ay|[Hh]ighway|[Hh]wy)(?:,\s*\p{Lu}[\p{L}'’.-]*(?:\s+\p{Lu}[\p{L}'’.-]*){0,2})?)/u);
  if (address) return address[1].replace(/[.,;:]+$/, '').trim();
  const match = value.match(/\b(?:from|at|to|near|by|outside|inside)\s+((?:[A-Z][\p{L}\w'’&.-]*)(?:\s+(?:[A-Z][\p{L}\w'’&.-]*|entrance|place|Depot|Kitchen|Bistro|Warehouse|Yard|Gate|Centre|Center|Shop|Road|Street|Rd|St)){0,4})/u);
  if (match) {
    const candidate = match[1].replace(/[.,;:]+$/, '').trim();
    if (!/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Today|Tomorrow)$/i.test(candidate) && candidate.length >= 3) {
      return candidate;
    }
  }
  // Real trade places are often named in lower case ("from the supplier",
  // "at the office", "to the job site"). Keep the preposition-bound noun as a
  // concrete place candidate; this does not guess from bare common nouns.
  const commonPlace = value.match(/\b(?:from|at|to|near|by|outside|inside)\s+(?:the\s+)?(supplier|job\s+site|site|office|warehouse|yard|depot|store|shop|merchant|client(?:'s)?\s+(?:place|office|site)?|workshop|factory)\b/i);
  if (!commonPlace) return null;
  return commonPlace[1].replace(/\s+/g, ' ').trim();
}
/** Require every meaningful job-name token; a shared generic word is not enough. */
export function hasStrongJobNameMatch(summary: string, jobName: string): boolean {
  const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  const summaryTokens = new Set(normalize(summary));
  const jobTokens = normalize(jobName).filter((token) => !['the', 'and'].includes(token));
  return jobTokens.length > 0 && jobTokens.every((token) => summaryTokens.has(token));
}


/**
 * Remove only a recognizable temporal phrase when its date was actually
 * applied to scheduling fields. If no date was resolved, preserve the wording.
 */
export function stripAppliedCaptureTemporalPhrase(title: string, source: string, dateApplied: boolean): string {
  if (!dateApplied) return title.trim();
  const temporalPatterns = [
    /\b(?:tomorrow|today)\s+(?:morning|afternoon|evening|arvo)\b/ig,
    /\b(?:tomorrow(?:\s+(?:morning|afternoon|evening))?|today(?:\s+(?:morning|afternoon|evening))?|tonight|this\s+(?:morning|afternoon|evening|arvo|weekend)|after\s+smoko|next\s+week(?:'s)?|before\s+the\s+weekend)\b/ig,
    /\bby\s+(?:the\s+)?(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|tomorrow|today|\d{1,2}(?:st|nd|rd|th))\b/ig,
    /\bbefore\s+(?:the\s+)?(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|tomorrow|today|\d{1,2}(?:st|nd|rd|th))\b/ig,
    /\bnext\s+(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)(?:\s+(?:morning|afternoon|evening|arvo))?\b/ig,
    /\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s+(?:morning|afternoon|evening|arvo|week)\b/ig,
    /\b(?:the\s+)?\d{1,2}(?:st|nd|rd|th)\b/ig,
    /\bend\s+of\s+(?:the\s+)?(?:week|month)\b/ig,
    /\bin\s+(?:a\s+)?fortnight(?:'s)?\b/ig,
    /\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/ig,
    /\bon\s+(?:the\s+)?(?:\d{1,2}(?:st|nd|rd|th)|(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)(?:\s+(?:morning|afternoon|evening|arvo))?)\b/ig,
    /\b(?:at|for)\s+\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)(?:\s+(?:on\s+)?(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday))?\b/ig,
    /\b(?:at|before|by)\s+(?:[01]?\d|2[0-3])(?::\d{2})?\b/ig,
    /\b(?:at\s+)?\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)\s+(?:on\s+)?(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/ig,
  ];
  const consumed = temporalPatterns
    .flatMap((pattern) => [...source.matchAll(pattern)].map((match) => match[0]))
    .sort((a, b) => b.length - a.length);
  let cleaned = title;
  for (const phrase of consumed) {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    cleaned = cleaned.replace(new RegExp(escaped, 'ig'), ' ');
  }
  return cleaned
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/[\s,.;:!?]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Provider item splitting is unsafe when it could detach an action from its condition. */
export function canUseEnrichedItemSplit(
  itemsGrounded: boolean,
  proposals: Array<{ conditionRaw?: string; triggerCondition?: string | null }>,
): boolean {
  return itemsGrounded && !proposals.some((proposal) =>
    !!(proposal.conditionRaw?.trim() || proposal.triggerCondition?.trim())
  );
}

/** Remove an encounter condition from a task label after preserving it as trigger metadata. */
export function stripEncounterConditionPhrase(title: string, sourceOrCondition: string): string {
  const phrase = extractEncounterConditionText(sourceOrCondition);
  if (!phrase) return title.trim();
  return title
    .replace(new RegExp(phrase, 'ig'), ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/[\s,.;:!?]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
