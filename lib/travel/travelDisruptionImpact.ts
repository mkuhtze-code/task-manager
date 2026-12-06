export type TravelDisruptionKind =
  | 'delay' | 'cancellation' | 'schedule_change' | 'missed_connection'
  | 'booking_change' | 'closure' | 'weather' | 'other';

export type TravelDisruptionImpactStatus =
  | 'conflict' | 'tight' | 'route_unverified' | 'unknown'
  | 'booking_cancelled' | 'no_linked_activity';

export type DisruptionActivity = {
  id: string;
  tripDayId: string;
  date: string;
  text: string;
  orderIndex: number;
  status: 'pending' | 'done';
  timeType: 'flexible' | 'fixed';
  fixedTime: string | null;
  lat?: number | null;
  lng?: number | null;
};

export type TravelDisruptionImpact = {
  status: TravelDisruptionImpactStatus;
  severity: 'critical' | 'action_required' | 'watch' | 'informational';
  linkedActivityId: string | null;
  linkedActivityTitle: string | null;
  timingShiftMins: number | null;
  nextFixedActivityId: string | null;
  nextFixedActivityTitle: string | null;
  baselineWindowMins: number | null;
  projectedWindowMins: number | null;
  routeEvidence: 'not_assessed';
  explanation: string;
  itineraryChanged: false;
};

function wallClockEpoch(date: string, time: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}/.test(time)) return null;
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.slice(0, 5).split(':').map(Number);
  if (hour > 23 || minute > 59) return null;
  return Date.UTC(year, month - 1, day, hour, minute);
}

function zonedWallClockEpoch(value: string | null, timeZone: string): number | null {
  if (!value) return null;
  const instant = new Date(value);
  if (!Number.isFinite(instant.getTime())) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(instant);
    const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
    return wallClockEpoch(`${part('year')}-${part('month')}-${part('day')}`, `${part('hour')}:${part('minute')}`);
  } catch {
    return null;
  }
}

export function assessTravelDisruptionImpact(input: {
  kind: TravelDisruptionKind;
  timeZone: string;
  linkedActivity: DisruptionActivity | null;
  itinerary: DisruptionActivity[];
  originalEndAt?: string | null;
  revisedEndAt?: string | null;
}): TravelDisruptionImpact {
  const linked = input.linkedActivity;
  const base = {
    linkedActivityId: linked?.id ?? null,
    linkedActivityTitle: linked?.text ?? null,
    timingShiftMins: null as number | null,
    nextFixedActivityId: null as string | null,
    nextFixedActivityTitle: null as string | null,
    baselineWindowMins: null as number | null,
    projectedWindowMins: null as number | null,
    routeEvidence: 'not_assessed' as const,
    itineraryChanged: false as const,
  };
  if (input.kind === 'cancellation') {
    return { ...base, status: 'booking_cancelled', severity: 'critical', explanation: linked
      ? 'The linked itinerary activity is still present. Review or replace it explicitly; no itinerary change was made.'
      : 'The booking is reported cancelled, but it is not linked to an itinerary activity.' };
  }
  if (!linked) {
    return { ...base, status: 'no_linked_activity', severity: 'action_required',
      explanation: 'This disruption is recorded as evidence only. Link it to an itinerary activity to assess downstream timing.' };
  }
  if (linked.status === 'done') {
    return { ...base, status: 'unknown', severity: 'informational',
      explanation: 'The linked activity is already marked done. The disruption is retained as history; no downstream projection was made.' };
  }
  const original = zonedWallClockEpoch(input.originalEndAt ?? null, input.timeZone);
  const revised = zonedWallClockEpoch(input.revisedEndAt ?? null, input.timeZone);
  const shift = input.originalEndAt && input.revisedEndAt
    ? Math.round((Date.parse(input.revisedEndAt) - Date.parse(input.originalEndAt)) / 60000)
    : null;
  const candidates = input.itinerary
    .filter((item) => (item.date > linked.date || (item.date === linked.date && item.orderIndex > linked.orderIndex)) && item.status !== 'done' && item.timeType === 'fixed' && item.fixedTime && item.id !== linked.id)
    .sort((a, b) => a.date.localeCompare(b.date) || a.orderIndex - b.orderIndex);
  const next = candidates[0] ?? null;
  const nextEpoch = next ? wallClockEpoch(next.date, next.fixedTime as string) : null;
  const baseline = original !== null && nextEpoch !== null ? Math.round((nextEpoch - original) / 60000) : null;
  const projected = revised !== null && nextEpoch !== null ? Math.round((nextEpoch - revised) / 60000) : null;
  const status: TravelDisruptionImpactStatus = projected === null
    ? 'unknown'
    : projected <= 0 ? 'conflict'
      : projected <= 30 ? 'tight' : 'route_unverified';
  const severity = status === 'conflict' ? 'critical'
    : status === 'tight' ? 'action_required'
      : status === 'route_unverified' ? 'watch' : 'action_required';
  const explanation = status === 'conflict'
    ? 'The revised arrival is at or after the next fixed itinerary activity. This is a timing conflict; the itinerary has not been changed.'
    : status === 'tight'
      ? 'The revised arrival leaves 30 minutes or less before the next fixed activity. Route and transfer time are not included.'
      : status === 'route_unverified'
        ? 'A positive time window remains before the next fixed activity, but transfer time is unknown. Do not treat this as a verified connection.'
        : 'There is not enough linked timing evidence to calculate downstream impact.';
  return {
    ...base, status, severity, timingShiftMins: shift,
    nextFixedActivityId: next?.id ?? null, nextFixedActivityTitle: next?.text ?? null,
    baselineWindowMins: baseline, projectedWindowMins: projected, explanation,
  };
}
