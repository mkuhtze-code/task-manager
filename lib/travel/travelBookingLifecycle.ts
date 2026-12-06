export const TRAVEL_BOOKING_STATUSES = [
  'unconfirmed', 'held', 'confirmed', 'changed', 'cancelled', 'completed',
] as const;
export type TravelBookingStatus = (typeof TRAVEL_BOOKING_STATUSES)[number];

export const TRAVEL_EVIDENCE_STATUSES = [
  'unverified', 'documented', 'provider_verified', 'disputed', 'stale',
] as const;
export type TravelEvidenceStatus = (typeof TRAVEL_EVIDENCE_STATUSES)[number];

const ALLOWED_TRANSITIONS: Record<TravelBookingStatus, readonly TravelBookingStatus[]> = {
  unconfirmed: ['held', 'confirmed', 'cancelled'],
  held: ['confirmed', 'changed', 'cancelled'],
  confirmed: ['changed', 'cancelled', 'completed'],
  changed: ['confirmed', 'cancelled', 'completed'],
  cancelled: [],
  completed: [],
};

export function canTransitionTravelBooking(
  current: TravelBookingStatus,
  next: TravelBookingStatus,
): boolean {
  return ALLOWED_TRANSITIONS[current]?.includes(next) ?? false;
}

export function validateTravelBookingTransition(
  current: TravelBookingStatus,
  next: TravelBookingStatus,
): { ok: true } | { ok: false; reason: string } {
  if (current === next) return { ok: true };
  if (canTransitionTravelBooking(current, next)) return { ok: true };
  if (current === 'cancelled') {
    return { ok: false, reason: 'A cancelled booking is terminal. Create a new record for a replacement booking.' };
  }
  if (current === 'completed') {
    return { ok: false, reason: 'A completed booking is terminal and cannot be reopened.' };
  }
  return { ok: false, reason: `Cannot move a booking from ${current} to ${next}.` };
}

/** User-entered confirmation is not provider verification. */
export function resolveTravelEvidenceStatus(input: {
  hasAttachment: boolean;
  requested?: TravelEvidenceStatus;
}): TravelEvidenceStatus {
  if (input.requested === 'provider_verified') return 'unverified';
  if (input.requested === 'disputed' || input.requested === 'stale') return input.requested;
  if (input.requested === 'documented') return input.hasAttachment ? 'documented' : 'unverified';
  return input.hasAttachment ? 'documented' : 'unverified';
}
