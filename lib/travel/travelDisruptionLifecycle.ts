export const TRAVEL_DISRUPTION_STATUSES = ['open','acknowledged','resolved','dismissed'] as const;
export type TravelDisruptionStatus = (typeof TRAVEL_DISRUPTION_STATUSES)[number];

const ALLOWED: Record<TravelDisruptionStatus, readonly TravelDisruptionStatus[]> = {
  open: ['acknowledged','resolved','dismissed'],
  acknowledged: ['resolved','dismissed'],
  resolved: [],
  dismissed: [],
};

export function validateTravelDisruptionStatusTransition(
  current: TravelDisruptionStatus, next: TravelDisruptionStatus,
): { ok: true } | { ok: false; reason: string } {
  if (current === next) return { ok: true };
  if (ALLOWED[current]?.includes(next)) return { ok: true };
  if (current === 'resolved' || current === 'dismissed') {
    return { ok: false, reason: 'Resolved and dismissed disruptions are terminal. Record a new event if circumstances change.' };
  }
  return { ok: false, reason: `Cannot move a disruption from ${current} to ${next}.` };
}
