import { analyzeTravelDay } from '@/lib/travel/travelFeasibility';

export type SortableActivity = {
  id: string;
  text: string;
  time_type: 'flexible' | 'fixed';
  fixed_time: string | null;
  estimate_mins: number;
  drive_mins_to_next: number;
  order_index: number;
  lat: number | null;
  lng: number | null;
};

export type SortMode = 'what_fits' | 'close_to_accom' | 'nearby_me' | 'manual';

function haversineMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Fixed items retain their chronological slots; flexible items reorder only
// among flexible slots. This is deliberately not an automatic scheduler.
export function sortActivities(
  activities: SortableActivity[],
  mode: SortMode,
  referencePoint: { lat: number; lng: number } | null
): SortableActivity[] {
  const fixed = activities.filter((a) => a.time_type === 'fixed');
  const flexible = activities.filter((a) => a.time_type === 'flexible');
  let sortedFlexible = [...flexible];

  if (mode === 'manual') {
    sortedFlexible.sort((a, b) => a.order_index - b.order_index);
  } else if ((mode === 'close_to_accom' || mode === 'nearby_me') && referencePoint) {
    sortedFlexible.sort((a, b) => {
      if (a.lat == null || a.lng == null) return 1;
      if (b.lat == null || b.lng == null) return -1;
      return haversineMeters(referencePoint, { lat: a.lat, lng: a.lng }) -
        haversineMeters(referencePoint, { lat: b.lat, lng: b.lng });
    });
  } else if (mode === 'what_fits') {
    sortedFlexible.sort((a, b) =>
      (a.estimate_mins + a.drive_mins_to_next) - (b.estimate_mins + b.drive_mins_to_next));
  } else {
    sortedFlexible.sort((a, b) => a.order_index - b.order_index);
  }

  const fixedSorted = [...fixed].sort((a, b) => (a.fixed_time || '').localeCompare(b.fixed_time || ''));
  const original = [...activities].sort((a, b) => a.order_index - b.order_index);
  const result: SortableActivity[] = [];
  let flexPtr = 0;
  let fixedPtr = 0;
  for (const orig of original) {
    if (orig.time_type === 'fixed') result.push(fixedSorted[fixedPtr++]);
    else result.push(sortedFlexible[flexPtr++]);
  }
  return result;
}

/**
 * Hard conflicts are emitted only when the known minimum arrival is already
 * later than the fixed time. A missing leg is unknown, not a zero-minute drive.
 */
export function findFixedTimeConflicts(
  orderedActivities: SortableActivity[],
  dayStartMinutes: number,
  driveFromBaseMins: number | null = 0,
): Record<string, boolean> {
  const assessment = analyzeTravelDay({
    dayStartMins: dayStartMinutes,
    dayEndMins: Number.POSITIVE_INFINITY,
    stops: orderedActivities.map((activity, index) => ({
      id: activity.id,
      fixedTime: activity.time_type === 'fixed' ? activity.fixed_time : null,
      durationMins: activity.estimate_mins,
      driveFromPreviousMins: index === 0
        ? driveFromBaseMins
        : orderedActivities[index - 1].drive_mins_to_next > 0
          ? orderedActivities[index - 1].drive_mins_to_next
          : null,
    })),
  });
  return Object.fromEntries(assessment.hardConflictIds.map((id) => [id, true]));
}

/**
 * Fixed-time stops after a missing drive are unverifiable, not automatically
 * impossible. Keep this separate from hard conflicts.
 */
export function findUnverifiableFixedTimeStops(
  orderedActivities: SortableActivity[],
  baseDriveUnknown = false,
): Record<string, boolean> {
  const result: Record<string, boolean> = {};
  let unknownDriveBefore = baseDriveUnknown;

  orderedActivities.forEach((activity, index) => {
    if (activity.time_type === 'fixed' && activity.fixed_time && unknownDriveBefore) {
      result[activity.id] = true;
    }
    if (index < orderedActivities.length - 1 && activity.drive_mins_to_next <= 0) {
      unknownDriveBefore = true;
    }
    // A fixed-time anchor restores clock certainty for later sequence items.
    if (activity.time_type === 'fixed' && activity.fixed_time) unknownDriveBefore = false;
  });
  return result;
}
