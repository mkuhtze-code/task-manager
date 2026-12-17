/**
 * Optional, kind-specific facts for one commitment.
 *
 * Stored as one JSON object on meetings.details so a booking reference, call
 * link or arrival window has a real home. Hidden facts stay in the object when
 * the Type changes: the UI shows only the fields for the current kind.
 */

export const COMMITMENT_DETAIL_KEYS = [
  'brief',
  'phone',
  'joinUrl',
  'arrivalWindow',
  'travelNote',
  'accessNote',
  'reference',
  'provider',
  'cost',
  'bookingUrl',
] as const;

export type CommitmentDetailKey = (typeof COMMITMENT_DETAIL_KEYS)[number];
export type CommitmentDetails = Partial<Record<CommitmentDetailKey, string>>;

const ALLOWED = new Set<string>(COMMITMENT_DETAIL_KEYS);
const URL_KEYS = new Set<CommitmentDetailKey>(['joinUrl', 'bookingUrl']);

export const DETAIL_LIMITS: Record<CommitmentDetailKey, number> = {
  brief: 2000,
  phone: 40,
  joinUrl: 1000,
  arrivalWindow: 300,
  travelNote: 300,
  accessNote: 300,
  reference: 300,
  provider: 300,
  cost: 300,
  bookingUrl: 1000,
};

export type DetailsValidation =
  | { ok: true; value: CommitmentDetails }
  | { ok: false; error: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Only http(s) links are made clickable. Anything else is ignored. */
export function safeHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.href;
  } catch {
    return null;
  }
}

/** Turn a typed phone number into a tel link. Returns null when no digits. */
export function telHref(value: string | null | undefined): string | null {
  if (!value) return null;
  const digits = value.replace(/[^0-9+]/g, '');
  if (!/[0-9]/.test(digits)) return null;
  return `tel:${digits}`;
}

/** A device map link from the saved coords, or the typed place as fallback. */
export function directionsHref(
  locationText: string | null | undefined,
  lat?: number | null,
  lng?: number | null,
): string | null {
  const hasCoords =
    typeof lat === 'number' && Number.isFinite(lat) &&
    typeof lng === 'number' && Number.isFinite(lng);
  const destination = hasCoords
    ? `${lat},${lng}`
    : (locationText ?? '').trim();
  if (!destination) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
}

/**
 * Tolerant read for rendering. Unknown keys and non-string values are ignored.
 * Writes always go through normalizeCommitmentDetails first.
 */
export function readCommitmentDetails(raw: unknown): CommitmentDetails {
  if (!isPlainObject(raw)) return {};
  const out: CommitmentDetails = {};
  for (const key of COMMITMENT_DETAIL_KEYS) {
    const value = raw[key];
    if (typeof value !== 'string') continue;
    const trimmed = value.trim();
    if (!trimmed) continue;
    if (URL_KEYS.has(key) && !safeHttpUrl(trimmed)) continue;
    out[key] = trimmed.slice(0, DETAIL_LIMITS[key]);
  }
  return out;
}

/** Validate and trim one details object for storage. */
export function normalizeCommitmentDetails(input: unknown): DetailsValidation {
  if (!isPlainObject(input)) {
    return { ok: false, error: 'details must be an object.' };
  }
  for (const key of Object.keys(input)) {
    if (!ALLOWED.has(key)) {
      return { ok: false, error: `Unsupported commitment detail field: ${key}.` };
    }
  }

  const value: CommitmentDetails = {};
  for (const key of COMMITMENT_DETAIL_KEYS) {
    const raw = input[key];
    if (raw === undefined || raw === null) continue;
    if (typeof raw !== 'string') {
      return { ok: false, error: `${key} must be text.` };
    }
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (trimmed.length > DETAIL_LIMITS[key]) {
      return { ok: false, error: `${key} is too long.` };
    }
    if (URL_KEYS.has(key) && !safeHttpUrl(trimmed)) {
      return { ok: false, error: `${key} must be an http or https link.` };
    }
    if (key === 'phone' && !/^[0-9+().\-\s]+$/.test(trimmed)) {
      return { ok: false, error: 'phone can only contain digits, spaces and + - ( ).' };
    }
    value[key] = trimmed;
  }
  return { ok: true, value };
}
