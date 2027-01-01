import type { Task } from '@/lib/taskTypes';
import type { Coords } from '@/lib/todayRoute';

export type DayRouteCommitmentStop = {
  id: string;
  text: string;
  location_text?: string | null;
  lat?: number | null;
  lng?: number | null;
  start_at?: string | null;
  all_day?: boolean;
};

type TodayRouteDerivationInput = {
  visibleTasks: Task[];
  orderedTasks: Task[];
  geoAware: boolean;
  driveFromBaseMins: number;
  gpsCoords: Coords | null;
  currentBase: { coords: Coords | null; label: string | null };
  basePolyline: string | null;
  isRouteStop: (task: Task) => boolean;
  /** Meetings and calendar commitments that belong to the viewed day. */
  commitmentStops?: DayRouteCommitmentStop[];
};

type MapStop = {
  id: string;
  text: string;
  location_text: string | null;
  lat: number | null;
  lng: number | null;
  route_polyline: string | null;
};

function finiteCoords(item: { lat?: number | null; lng?: number | null }): boolean {
  return (
    typeof item.lat === 'number' &&
    Number.isFinite(item.lat) &&
    typeof item.lng === 'number' &&
    Number.isFinite(item.lng)
  );
}

/** A map stop needs a real place: non-empty address text or valid coordinates. */
export function hasRealAddress(item: {
  location_text?: string | null;
  lat?: number | null;
  lng?: number | null;
}): boolean {
  return Boolean(item.location_text?.trim()) || finiteCoords(item);
}

function minuteOfClock(value: string | null | undefined): number | null {
  if (!value) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return hour * 60 + minute;
}

function minuteOfIso(value: string | null | undefined): number | null {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return date.getHours() * 60 + date.getMinutes();
}

function mergeMapStops(
  taskStops: Array<{ stop: MapStop; minute: number | null }>,
  commitmentStops: DayRouteCommitmentStop[],
): MapStop[] {
  const result: Array<{ stop: MapStop; minute: number | null }> = [...taskStops];
  const orderedCommitments = [...commitmentStops].sort((a, b) => {
    const aMinute = a.all_day ? -1 : minuteOfIso(a.start_at) ?? Number.POSITIVE_INFINITY;
    const bMinute = b.all_day ? -1 : minuteOfIso(b.start_at) ?? Number.POSITIVE_INFINITY;
    return aMinute - bMinute;
  });

  for (const item of orderedCommitments) {
    if (!hasRealAddress(item)) continue;
    const stop: MapStop = {
      id: item.id,
      text: item.text?.trim() || 'Commitment',
      location_text: item.location_text ?? null,
      lat: typeof item.lat === 'number' && Number.isFinite(item.lat) ? item.lat : null,
      lng: typeof item.lng === 'number' && Number.isFinite(item.lng) ? item.lng : null,
      route_polyline: null,
    };
    const minute = item.all_day ? -1 : minuteOfIso(item.start_at);
    let insertAt: number;
    if (item.all_day) {
      insertAt = 0;
    } else if (minute != null) {
      const firstLater = result.findIndex((entry) => entry.minute != null && entry.minute > minute);
      if (firstLater >= 0) {
        insertAt = firstLater;
      } else {
        let lastEarlier = -1;
        result.forEach((entry, index) => {
          if (entry.minute != null && entry.minute <= minute) lastEarlier = index;
        });
        insertAt = lastEarlier >= 0 ? lastEarlier + 1 : result.length;
      }
    } else {
      insertAt = result.length;
    }
    result.splice(insertAt, 0, { stop, minute });
  }

  return result.map((entry) => entry.stop);
}

/**
 * Derive the shared route representation used by Today capacity, task rows,
 * and MapView. This is intentionally a pure projection of existing state.
 */
export function deriveTodayRoute({
  visibleTasks,
  orderedTasks,
  geoAware,
  driveFromBaseMins,
  gpsCoords,
  currentBase,
  basePolyline,
  isRouteStop,
  commitmentStops = [],
}: TodayRouteDerivationInput) {
  // Route drive time only enters capacity math in geo_aware mode. Each
  // located task carries its own outgoing leg's drive_mins_to_next (the
  // last located task carries the return leg back to the start), and the
  // origin → first leg is held in driveFromBaseMins.
  const locatedDriveSum = geoAware
    ? visibleTasks
        .filter((task) => isRouteStop(task))
        .reduce((sum, task) => sum + (task.drive_mins_to_next || 0), 0)
    : 0;
  const routeDriveMins = geoAware ? driveFromBaseMins + locatedDriveSum : 0;

  // The located destinations in on-screen (geo) order. Leg rows and the
  // route map both render from this sequence.
  const locatedInOrder = orderedTasks.filter((task) => isRouteStop(task));
  const locatedIndexById: Record<string, number> = {};
  locatedInOrder.forEach((task, index) => (locatedIndexById[task.id] = index));

  // The route's start point: live GPS when we have a fix, else the
  // current Home/Work base the order was built from.
  const routeOrigin = gpsCoords ?? currentBase.coords;
  const originLabel = gpsCoords
    ? 'current location'
    : currentBase.label === 'work'
      ? 'office'
      : currentBase.label === 'home'
        ? 'home'
        : 'start';

  // Keep MapView's existing base marker and polyline handoff unchanged.
  const mapBase = routeOrigin && basePolyline
    ? {
        location_text: gpsCoords ? 'Current location' : currentBase.label === 'work' ? 'Office' : 'Home',
        lat: routeOrigin.lat,
        lng: routeOrigin.lng,
        route_polyline: basePolyline,
      }
    : null;

  // The map shows every Today stop with a real address, in Today's order.
  // Meetings and calendar commitments keep their place by clock time.
  const taskStops = orderedTasks
    .filter((task) => hasRealAddress(task))
    .map((task) => ({
      stop: {
        id: task.id,
        text: task.text,
        location_text: task.location_text,
        lat: task.lat,
        lng: task.lng,
        route_polyline: task.route_polyline,
      },
      minute: minuteOfClock(task.intended_time),
    }));
  const mapActivities = mergeMapStops(taskStops, commitmentStops);
  const hasRoute = geoAware && locatedInOrder.length > 0 && basePolyline != null;

  return {
    locatedDriveSum,
    routeDriveMins,
    locatedInOrder,
    locatedIndexById,
    routeOrigin,
    originLabel,
    mapBase,
    mapActivities,
    hasRoute,
  };
}
