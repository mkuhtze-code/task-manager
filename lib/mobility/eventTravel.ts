/**
 * Travel attached to one event (meeting or calendar event).
 *
 * Pure and deterministic. An event with a date, time and address gets a drive
 * out before it and, when a return base exists, a drive back after it. No trip
 * is created here. A trip only starts when the owner links the event.
 */

export type EventTravelSource = 'meeting' | 'calendar';

export type EventTravelInputEvent = {
  source: EventTravelSource;
  recordId: string;
  title: string;
  startAt: string;
  endAt: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
  /** A linked trip owns its own day sequence, so no automatic drive back. */
  linkedToTrip?: boolean;
};

export type EventTravelBase = {
  label: string;
  lat: number;
  lng: number;
} | null;

export type EventTravelRouteLegs = {
  /** Minutes from the start base to the event. Null when unknown. */
  outboundMins: number | null;
  /** Minutes from the event back to the return base. Null when unknown. */
  returnMins: number | null;
};

export type EventTravelLeg = {
  id: string;
  title: string;
  startAt: string | null;
  endAt: string;
  driveMins: number | null;
  detail: string | null;
  scheduled: boolean;
};

export type EventTravelSummary = {
  /** `meeting:<id>` or `calendar:<id>`. */
  id: string;
  source: EventTravelSource;
  recordId: string;
  title: string;
  startAt: string;
  endAt: string;
  driveMins: number | null;
  leaveByAt: string | null;
  originLabel: string | null;
  startPointMissing: boolean;
  routeUnavailable: boolean;
  outbound: EventTravelLeg | null;
  returnTrip: EventTravelLeg | null;
};

export function eventTravelKey(source: EventTravelSource, recordId: string): string {
  return `${source}:${recordId}`;
}

export function eventTravelPointId(source: EventTravelSource, recordId: string): string {
  return `event:${source}:${recordId}`;
}

export function eventHasAddress(event: Pick<EventTravelInputEvent, 'address' | 'lat' | 'lng'>): boolean {
  const hasCoords = typeof event.lat === 'number' && Number.isFinite(event.lat) &&
    typeof event.lng === 'number' && Number.isFinite(event.lng);
  return Boolean(event.address?.trim()) || hasCoords;
}

function validMins(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1440
    ? Math.round(value)
    : null;
}

function legalClock(iso: string, timeZone?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  if (timeZone) {
    try {
      return new Intl.DateTimeFormat('en-GB', {
        timeZone, hour: '2-digit', minute: '2-digit', hour12: false,
      }).format(date);
    } catch {
      /* fall back to the device clock */
    }
  }
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/** Short line shown on the event itself. */
export function formatEventTravelLabel(
  summary: Pick<EventTravelSummary, 'driveMins' | 'leaveByAt' | 'startPointMissing' | 'routeUnavailable'>,
  timeZone?: string,
): string | null {
  if (summary.startPointMissing) return 'Start point is missing';
  if (summary.driveMins == null) {
    return summary.routeUnavailable ? 'Drive time unavailable' : null;
  }
  const drive = `${Math.round(summary.driveMins)} min drive`;
  const leave = summary.leaveByAt ? legalClock(summary.leaveByAt, timeZone) : '';
  return leave ? `${drive} · Leave by ${leave}` : drive;
}

/** One local clock string (`HH:MM`) for a time block or leave-by line. */
export function eventTravelClock(iso: string | null | undefined, timeZone?: string): string {
  return iso ? legalClock(iso, timeZone) : '';
}

export function deriveEventTravel(input: {
  events: EventTravelInputEvent[];
  origin: EventTravelBase;
  returnTo: EventTravelBase;
  routes?: Record<string, EventTravelRouteLegs>;
}): EventTravelSummary[] {
  const origin = input.origin;
  const returnTo = input.returnTo;
  const summaries: EventTravelSummary[] = [];
  // Only the day's last timed event can end back at the return base. Earlier
  // events leave the person at the next stop, not automatically at home.
  let lastStartMs = Number.NEGATIVE_INFINITY;
  for (const event of input.events) {
    const start = Date.parse(event.startAt);
    const end = Date.parse(event.endAt);
    if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
      lastStartMs = Math.max(lastStartMs, start);
    }
  }

  for (const event of input.events) {
    const startMs = Date.parse(event.startAt);
    const endMs = Date.parse(event.endAt);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) continue;
    if (!eventHasAddress(event)) continue;

    const id = eventTravelKey(event.source, event.recordId);
    const hasCoords = typeof event.lat === 'number' && Number.isFinite(event.lat) &&
      typeof event.lng === 'number' && Number.isFinite(event.lng);
    const legs = input.routes?.[id];
    const startPointMissing = origin === null;
    const driveMins = startPointMissing ? null : (hasCoords ? validMins(legs?.outboundMins) : null);
    const leaveByAt = driveMins != null
      ? new Date(startMs - driveMins * 60000).toISOString()
      : null;
    const routeUnavailable = !startPointMissing && driveMins == null;

    let outbound: EventTravelLeg | null = null;
    const outId = `event-travel-out:${id}`;
    const outTitle = `Drive to ${event.title.trim() || 'event'}`;
    if (startPointMissing) {
      outbound = {
        id: outId, title: outTitle, startAt: null, endAt: event.startAt,
        driveMins: null, detail: 'Start point is missing', scheduled: false,
      };
    } else if (driveMins != null && driveMins > 0) {
      outbound = {
        id: outId, title: outTitle, startAt: leaveByAt, endAt: event.startAt,
        driveMins, detail: origin ? `From ${origin.label}` : null, scheduled: true,
      };
    } else if (routeUnavailable) {
      outbound = {
        id: outId, title: outTitle, startAt: null, endAt: event.startAt,
        driveMins: null, detail: 'Drive time unavailable', scheduled: false,
      };
    }

    let returnTrip: EventTravelLeg | null = null;
    if (returnTo && hasCoords && !event.linkedToTrip && startMs === lastStartMs) {
      const returnMins = validMins(legs?.returnMins);
      if (returnMins != null && returnMins > 0) {
        returnTrip = {
          id: `event-travel-back:${id}`,
          title: returnTo.label === 'Home' ? 'Drive back home' : `Drive back to ${returnTo.label.toLowerCase()}`,
          startAt: event.endAt,
          endAt: new Date(endMs + returnMins * 60000).toISOString(),
          driveMins: returnMins,
          detail: `To ${returnTo.label}`,
          scheduled: true,
        };
      }
    }

    summaries.push({
      id, source: event.source, recordId: event.recordId, title: event.title,
      startAt: event.startAt, endAt: event.endAt,
      driveMins, leaveByAt, originLabel: origin?.label ?? null,
      startPointMissing, routeUnavailable, outbound, returnTrip,
    });
  }

  return summaries;
}

/** True when one event spans more than one local calendar day. */
export function eventSpansMultipleDays(startAt: string | null, endAt: string | null, timeZone?: string): boolean {
  if (!startAt || !endAt) return false;
  const start = new Date(startAt);
  const end = new Date(endAt);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) return false;
  const dayKey = (date: Date) => {
    if (timeZone) {
      try {
        return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
      } catch { /* use the device clock */ }
    }
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  };
  return dayKey(start) !== dayKey(end);
}

/**
 * "Make a trip" is offered only when the event is multi-day or when the day
 * has several stops to hold together.
 */
export function shouldOfferMakeTrip(input: {
  startAt: string | null;
  endAt: string | null;
  sameDayStopCount?: number;
  timeZone?: string;
}): boolean {
  return eventSpansMultipleDays(input.startAt, input.endAt, input.timeZone) ||
    (input.sameDayStopCount ?? 0) > 1;
}
