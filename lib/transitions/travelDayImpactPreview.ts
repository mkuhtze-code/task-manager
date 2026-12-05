import { assessTravelDayWithMeetings, type TravelDaySequenceMeeting, type TravelDaySequenceStop } from '@/lib/travel/travelDaySequence';
import type { CommitmentTransition } from '@/lib/transitions/commitmentTransitions';

export type TravelImpactSnapshot = {
  tripDayId: string;
  date: string;
  timeZone: string;
  dayStartMins: number;
  dayEndMins: number;
  baseDriveMins: number | null;
  stops: Array<TravelDaySequenceStop & { title?: string; place?: string | null }>;
  meetings: TravelDaySequenceMeeting[];
  dateOnlyJobs: Array<{ id: string; name: string; scheduledDate: string }>;
};

export type TravelImpactChange =
  | { operation: 'create'; targetTripDayId: string; proposalId: string; title: string; fixedTime: string; durationMins: number | null; place?: string | null }
  | { operation: 'update'; targetTripDayId: string; activityId: string; fixedTime?: string | null; durationMins?: number | null; place?: string | null; title?: string; orderIndex?: number; driveMinsToNext?: number | null }
  | { operation: 'move'; sourceTripDayId: string; targetTripDayId: string; activityId: string };

function validClock(value: string): boolean {
  return /^([01]\\d|2[0-3]):[0-5]\\d$/.test(value);
}
function counts(items: CommitmentTransition[]) {
  return items.reduce((result, item) => {
    result[item.status] += 1;
    return result;
  }, { clear: 0, tight: 0, conflict: 0, unverifiable: 0 });
}
function assess(snapshot: TravelImpactSnapshot) {
  return assessTravelDayWithMeetings({
    dayStartMins: snapshot.dayStartMins,
    dayEndMins: snapshot.dayEndMins,
    baseDriveMins: snapshot.baseDriveMins,
    stops: snapshot.stops,
    meetings: snapshot.meetings,
  });
}
function changedTransitions(before: CommitmentTransition[], after: CommitmentTransition[]) {
  const previous = new Map(before.map((item) => [item.id, item]));
  const nextIds = new Set(after.map((item) => item.id));
  const revised = after.map((item) => {
    const old = previous.get(item.id) ?? null;
    const changed = !old || old.status !== item.status || old.slackMins !== item.slackMins ||
      old.availableMins !== item.availableMins || old.evidence.status !== item.evidence.status ||
      old.evidence.durationMins !== item.evidence.durationMins;
    return { transitionId: item.id, before: old, after: item, changed };
  }).filter((item) => item.changed);
  const removed = before.filter((item) => !nextIds.has(item.id)).map((item) => ({
    transitionId: item.id, before: item,
    after: { ...item, status: 'unverifiable' as const, slackMins: null, availableMins: null, requiredMins: null, evidence: { status: 'unknown' as const, source: 'unknown' as const, durationMins: null } },
    changed: true, changeType: 'removed' as const,
  }));
  return [...revised, ...removed];
}

/** Read-only simulation across one or two Trip-local days. No route is calculated or inferred. */
export function previewTravelDayChange(snapshots: TravelImpactSnapshot[], change: TravelImpactChange) {
  const byId = new Map(snapshots.map((snapshot) => [snapshot.tripDayId, snapshot]));
  const target = byId.get(change.targetTripDayId);
  if (!target) throw new Error('The target Trip day is not part of this preview.');
  if (change.operation === 'create') {
    if (!change.proposalId.trim() || !change.title.trim() || !validClock(change.fixedTime)) throw new Error('A new fixed Travel stop requires a proposalId, title and Trip-local HH:mm time.');
    if (change.durationMins !== null && (!Number.isInteger(change.durationMins) || change.durationMins < 0 || change.durationMins > 1440)) throw new Error('durationMins must be null or an integer from 0 to 1440.');
  } else if (change.operation === 'update') {
    if (!change.activityId.trim() || (change.fixedTime !== undefined && change.fixedTime !== null && !validClock(change.fixedTime))) throw new Error('A valid activityId and Trip-local fixedTime are required.');
    if (change.durationMins !== undefined && change.durationMins !== null && (!Number.isInteger(change.durationMins) || change.durationMins < 0 || change.durationMins > 1440)) throw new Error('durationMins must be null or an integer from 0 to 1440.');
    if (change.orderIndex !== undefined && (!Number.isInteger(change.orderIndex) || change.orderIndex < 0 || change.orderIndex > 10000)) throw new Error('orderIndex must be an integer from 0 to 10000.');
    if (change.driveMinsToNext !== undefined && change.driveMinsToNext !== null && (!Number.isInteger(change.driveMinsToNext) || change.driveMinsToNext < 0 || change.driveMinsToNext > 1440)) throw new Error('driveMinsToNext must be null or an integer from 0 to 1440.');
  } else {
    if (!change.activityId.trim() || !byId.has(change.sourceTripDayId) || change.sourceTripDayId === change.targetTripDayId) throw new Error('A move requires distinct source and target Trip days and an activityId.');
  }

  const before = snapshots.map((snapshot) => ({ snapshot, result: assess(snapshot) }));
  const projected = new Map(snapshots.map((snapshot) => [snapshot.tripDayId, { ...snapshot, stops: snapshot.stops.map((stop) => ({ ...stop })) }]));
  if (change.operation === 'create') {
    const day = projected.get(change.targetTripDayId)!;
    if (day.stops.some((stop) => stop.id === 'preview:' + change.proposalId)) throw new Error('proposalId already exists in this preview.');
    if (day.stops.length) day.stops[day.stops.length - 1] = { ...day.stops[day.stops.length - 1], driveMinsToNext: null };
    day.stops.push({ id: 'preview:' + change.proposalId, title: change.title, place: change.place ?? null, fixedTime: change.fixedTime, durationMins: change.durationMins ?? 0, driveMinsToNext: null, sourceOrderIndex: day.stops.length });
  } else if (change.operation === 'update') {
    const day = projected.get(change.targetTripDayId)!;
    const index = day.stops.findIndex((stop) => stop.id === change.activityId);
    if (index < 0) throw new Error('The Travel activity is not present on the target Trip day.');
    let current = day.stops[index];
    const locationChanged = change.place !== undefined && change.place !== current.place;
    const orderChanged = change.orderIndex !== undefined && change.orderIndex !== index;
    if (orderChanged) {
      const [reordered] = day.stops.splice(index, 1);
      const nextIndex = Math.min(change.orderIndex!, day.stops.length);
      day.stops.splice(nextIndex, 0, reordered);
      day.baseDriveMins = null;
      day.stops = day.stops.map((stop, position) => ({ ...stop, sourceOrderIndex: position, driveMinsToNext: null }));
      index = nextIndex;
      current = day.stops[index];
    }
    day.stops[index] = {
      ...current,
      ...(change.title !== undefined ? { title: change.title } : {}),
      ...(change.place !== undefined ? { place: change.place } : {}),
      ...(locationChanged ? { driveMinsToNext: null } : {}),
      ...(change.driveMinsToNext !== undefined ? { driveMinsToNext: change.driveMinsToNext } : {}),
      ...(change.fixedTime !== undefined ? { fixedTime: change.fixedTime } : {}),
      ...(change.durationMins !== undefined ? { durationMins: change.durationMins ?? 0 } : {}),
    };
    if (locationChanged && index > 0) day.stops[index - 1] = { ...day.stops[index - 1], driveMinsToNext: null };
    if (locationChanged && index === 0) day.baseDriveMins = null;
  } else {
    const source = projected.get(change.sourceTripDayId)!;
    const index = source.stops.findIndex((stop) => stop.id === change.activityId);
    if (index < 0) throw new Error('The Travel activity is not present on the source Trip day.');
    const [moved] = source.stops.splice(index, 1);
    if (index === 0) source.baseDriveMins = null;
    const destination = projected.get(change.targetTripDayId)!;
    if (destination.stops.length) destination.stops[destination.stops.length - 1] = { ...destination.stops[destination.stops.length - 1], driveMinsToNext: null };
    if (destination.stops.length === 0) destination.baseDriveMins = null;
    destination.stops.push({ ...moved, driveMinsToNext: null, sourceOrderIndex: destination.stops.length });
    source.stops = source.stops.map((stop, i) => ({ ...stop, sourceOrderIndex: i, driveMinsToNext: null }));
  }

  const days = [...projected.values()].map((snapshot) => {
    const prior = before.find((item) => item.snapshot.tripDayId === snapshot.tripDayId)!.result;
    const next = assess(snapshot);
    return {
      tripDayId: snapshot.tripDayId,
      date: snapshot.date,
      beforeStatusCounts: counts(prior.transitions),
      projectedStatusCounts: counts(next.transitions),
      impacts: changedTransitions(prior.transitions, next.transitions),
      dateOnlyJobs: snapshot.dateOnlyJobs,
      sequence: snapshot.stops.map((stop) => ({ id: stop.id, title: stop.title ?? stop.id })),
    };
  });
  const baselineStatusCounts = { clear: 0, tight: 0, conflict: 0, unverifiable: 0 };
  const projectedStatusCounts = { clear: 0, tight: 0, conflict: 0, unverifiable: 0 };
  for (const day of days) {
    for (const key of Object.keys(baselineStatusCounts) as Array<keyof typeof baselineStatusCounts>) {
      baselineStatusCounts[key] += day.beforeStatusCounts[key];
      projectedStatusCounts[key] += day.projectedStatusCounts[key];
    }
  }
  return {
    operation: change.operation,
    days,
    baselineStatusCounts,
    projectedStatusCounts,
    impacts: days.flatMap((day) => day.impacts),
    sequence: days.flatMap((day) => day.sequence),
    authority: 'preview_only' as const,
    persistedRecordsChanged: false as const,
    routeEvidence: 'saved_only' as const,
    note: 'Trip-local preview only. Saved route evidence is reused only where itinerary adjacency remains valid. Moved or changed legs become unknown; no routes, times or distances are invented. Date-only Jobs remain date-only context and are not converted into timed appointments.',
  };
}
