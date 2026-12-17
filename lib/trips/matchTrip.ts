/** Match a captured commitment title to an existing Trip by name. */

export type TripLinkCandidate = {
  id: string;
  name: string;
  start_date?: string | null;
  end_date?: string | null;
};

export type TripLinkInfo = {
  id: string;
  name: string;
  place: string | null;
};

function tokens(value: string): string[] {
  return value
    .normalize('NFKD')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/** Normalize a trip name: case, punctuation, leading "the", and a "trip" suffix ignored. */
export function normalizeTripName(value: string): string[] {
  const parts = tokens(value);
  if (parts[0] === 'the') parts.shift();
  while (parts.length > 1 && (parts[parts.length - 1] === 'trip' || parts[parts.length - 1] === 'trips')) {
    parts.pop();
  }
  return parts;
}

function containsSequence(haystack: string[], needle: string[]): number {
  if (needle.length === 0 || needle.length > haystack.length) return -1;
  for (let i = 0; i <= haystack.length - needle.length; i += 1) {
    let ok = true;
    for (let j = 0; j < needle.length; j += 1) {
      if (haystack[i + j] !== needle[j]) {
        ok = false;
        break;
      }
    }
    if (ok) return i;
  }
  return -1;
}

/**
 * Find the best existing trip named in the text. Returns null when none match
 * so the caller keeps the current unlinked behaviour.
 */
export function findTripMention<T extends TripLinkCandidate>(
  text: string,
  trips: readonly T[],
): T | null {
  const words = tokens(text);
  if (!words.length || !trips.length) return null;
  let best: { trip: T; score: number; startDate: string } | null = null;
  for (const trip of trips) {
    const name = normalizeTripName(trip.name);
    if (!name.length) continue;
    const index = containsSequence(words, name);
    if (index < 0) continue;
    const next = words[index + name.length];
    const prev = words[index - 1];
    let score = name.join(' ').length * 10 + name.length * 4;
    if (next === 'trip' || next === 'trips') score += 40;
    if (prev === 'the' || prev === 'for' || prev === 'to' || prev === 'in') score += 8;
    const startDate = trip.start_date ?? '';
    if (
      !best ||
      score > best.score ||
      (score === best.score && startDate > best.startDate)
    ) {
      best = { trip, score, startDate };
    }
  }
  return best?.trip ?? null;
}

/** Choose a display place from the linked trip's days, stays, or name. */
export function resolveTripPlace(input: {
  tripName: string;
  preferredDate?: string | null;
  tripDays?: ReadonlyArray<{ date?: string | null; base_location_text?: string | null }>;
  accommodations?: ReadonlyArray<{ location_text?: string | null; check_in_date?: string | null }>;
}): string | null {
  const days = [...(input.tripDays ?? [])].sort((a, b) =>
    String(a.date ?? '').localeCompare(String(b.date ?? '')),
  );
  const preferred = input.preferredDate
    ? days.find((day) => day.date === input.preferredDate && day.base_location_text?.trim())
    : null;
  if (preferred?.base_location_text?.trim()) return preferred.base_location_text.trim();
  const dayPlace = days.find((day) => day.base_location_text?.trim());
  if (dayPlace?.base_location_text?.trim()) return dayPlace.base_location_text.trim();
  const stays = [...(input.accommodations ?? [])].sort((a, b) =>
    String(a.check_in_date ?? '').localeCompare(String(b.check_in_date ?? '')),
  );
  const stayPlace = stays.find((stay) => stay.location_text?.trim());
  if (stayPlace?.location_text?.trim()) return stayPlace.location_text.trim();
  return input.tripName.trim() || null;
}
