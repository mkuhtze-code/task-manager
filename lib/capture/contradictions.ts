import { parseThought } from '@/lib/unifiedInput/parse';
import { localDateStr } from '@/lib/timeFormat';
import { normalizeCaptureAmbiguousClock } from './captureSemantics';
import type { CaptureProposalItem } from './proposal';

export type SameTimePlaceContradiction = {
  kind: 'same_time_different_places';
  places: string[];
  date: string | null;
  time: string | null;
  message: string;
};

function normalise(value: string): string {
  return value.toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function stableId(rawText: string, discriminator: string): string {
  const value = `${rawText}\u0000${discriminator}`;
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `capture-${(hash >>> 0).toString(36)}`;
}

function titleCase(value: string): string {
  return value.trim().replace(/\s+/g, ' ').replace(/\b\p{L}/gu, (letter) => letter.toLocaleUpperCase());
}

function parsePlaceClause(clause: string, todayIso: string) {
  const placeMatch = clause.match(
    /\b(?:be|go|head|drive|travel|visit|stop|stay)\s+(?:in|to|at)\s+([\p{L}][\p{L}'’.-]*(?:\s+[\p{L}][\p{L}'’.-]*){0,3}?)(?=\s+(?:at|by|on|tomorrow|today|tonight|next\b|this\b|\d{1,2}(?::\d{2})?\s*(?:am|pm))\b|[,.;]|$)/iu,
  );
  if (!placeMatch) return null;
  const place = placeMatch[1].trim().replace(/[.,;:]+$/, '');
  if (!place) return null;
  const parsed = parseThought(clause, todayIso);
  const time = normalizeCaptureAmbiguousClock(clause, parsed.time?.label ?? null);
  return { place, date: parsed.date ?? null, time };
}

/**
 * "Be in Whangarei at 2pm tomorrow and also be in Pukekohe at 2pm tomorrow"
 * is two contradictory commitments, not one merged task. Return two clearly
 * flagged proposals so review can show the conflict without blocking Capture.
 */
export function detectSameTimePlaceContradiction(
  rawText: string,
  todayIso?: string,
): CaptureProposalItem[] | null {
  const text = rawText.trim();
  if (!text) return null;
  const clauses = text
    .split(/\s+(?:,\s*)?(?:and\s+also|and|then|also)\s+(?=(?:be|go|head|drive|travel|visit|stop|stay)\b)/i)
    .map((part) => part.trim().replace(/^[,;]\s*/, ''))
    .filter(Boolean);
  if (clauses.length < 2) return null;
  const today = todayIso ?? localDateStr(new Date());
  const parsed = clauses.map((clause) => parsePlaceClause(clause, today)).filter((item): item is NonNullable<typeof item> => !!item);
  if (parsed.length !== clauses.length || parsed.length < 2) return null;
  const first = parsed[0];
  if (!first.date || !first.time) return null;
  if (!parsed.every((item) => item.date === first.date && item.time === first.time)) return null;
  const distinctPlaces = [...new Map(parsed.map((item) => [normalise(item.place), item.place])).values()];
  if (distinctPlaces.length < 2) return null;

  const message = `Contradiction: ${distinctPlaces.join(' and ')} are both set for ${first.time} on ${first.date}. Review which commitment is right.`;
  const contradiction: SameTimePlaceContradiction = {
    kind: 'same_time_different_places',
    places: distinctPlaces,
    date: first.date,
    time: first.time,
    message,
  };
  return parsed.map((item, index) => ({
    proposalId: stableId(text, `contradiction:${index}:${normalise(item.place)}`),
    operation: 'create',
    summary: `Be in ${titleCase(item.place)}`,
    sourceText: clauses[index],
    surfaceDate: first.date,
    dueDate: null,
    intendedTime: first.time,
    timeRole: 'event',
    bookingAsAct: false,
    triggerCondition: null,
    estimateMins: null,
    existingTaskId: null,
    jobId: null,
    locationText: item.place,
    blocked: false,
    blockReason: null,
    selected: true,
    status: 'pending',
    confidence: 0.6,
    reason: 'contradiction_flag',
    contradiction,
    legacyFields: {
      kind: 'commitment',
      actionVerb: 'be',
      objectText: item.place,
      temporalRaw: first.time,
      temporalRelation: 'on',
      actionConfidence: 'medium',
      contradiction,
    },
  }));
}
