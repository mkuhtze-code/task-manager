export type SavedPlace = {
  id: string;
  user_id: string;
  name: string;
  keywords: string[];
  note: string | null;
  location_kind?: 'project' | 'supplier' | 'depot' | 'other';
  location_text?: string | null;
  lat?: number | null;
  lng?: number | null;
  provider_place_id?: string | null;
  location_verified_at?: string | null;
  created_at: string;
  updated_at: string;
};

export type SavedPlaceDraft = { name: string; keywords: string[]; note: string | null };

export function normalizePlaceTerm(value: string): string {
  return value.normalize('NFKC').trim().toLocaleLowerCase().replace(/\s+/g, ' ');
}

export function validateSavedPlaceDraft(input: SavedPlaceDraft): SavedPlaceDraft {
  const name = input.name.trim().replace(/\s+/g, ' ');
  if (!name) throw new Error('Enter a name for this place.');
  const keywords = [...new Set(input.keywords.map((item) => item.trim()).filter(Boolean))];
  return { name, keywords, note: input.note?.trim() || null };
}

function searchableWords(value: string): string {
  return normalizePlaceTerm(value).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** Exact, deterministic matching only; ambiguous matches intentionally return null. */
export function findSavedPlaceMatch(text: string, places: SavedPlace[]): SavedPlace | null {
  const source = ` ${searchableWords(text)} `;
  if (source.trim() === '') return null;
  const matches = places.filter((place) => [place.name, ...place.keywords].some((rawTerm) => {
    const term = searchableWords(rawTerm);
    return term.length > 0 && source.includes(` ${term} `);
  }));
  return matches.length === 1 ? matches[0] : null;
}
