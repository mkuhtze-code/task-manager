export type MobilityStopKind = 'job' | 'meeting' | 'task' | 'appointment' | 'supplier' | 'home' | 'office' | 'travel';
export type MobilityStop = {
  id: string; label: string; kind: MobilityStopKind; lat: number | null; lng: number | null;
  durationMins: number | null; fixedStartAt?: string | null; fixedEndAt?: string | null; completed?: boolean;
};
export type MobilityLeg = {
  fromId: string; toId: string; durationMins: number; distanceMeters?: number | null;
  source: 'traffic_aware' | 'baseline'; calculatedAt: string;
};
export type MobilityPlanStatus = 'ready' | 'tight' | 'conflict' | 'unverifiable' | 'empty';
export type MobilityPlannedStop = {
  stop: MobilityStop; sequence: number; arrivalAt: string | null; departureAt: string | null;
  driveFromPreviousMins: number | null; waitBeforeStartMins: number;
  slackBeforeFixedStartMins: number | null; evidence: 'traffic_aware' | 'baseline' | 'unknown';
};
export type DailyMobilityPlan = {
  status: MobilityPlanStatus; stops: MobilityPlannedStop[]; totalDriveMins: number | null;
  totalDistanceMeters: number | null; unlocatedStopIds: string[]; unverifiedLegs: string[];
  conflicts: Array<{ stopId: string; lateByMins: number; reason: string }>; notes: string[];
  routeIsAdvisory: true; scheduleMutated: false;
};
const key = (from: string, to: string) => from + '->' + to;
const validCoords = (s: MobilityStop) => s.lat !== null && s.lng !== null &&
  Number.isFinite(s.lat) && Number.isFinite(s.lng) && s.lat >= -90 && s.lat <= 90 && s.lng >= -180 && s.lng <= 180;
const validDuration = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1440;
const time = (value?: string | null) => value ? Date.parse(value) : Number.NaN;

/** Read-only daily planner. Fixed commitments remain chronological anchors. */
export function planDailyMobility(input: {
  dayStartAt: string; start: MobilityStop; end?: MobilityStop | null;
  stops: MobilityStop[]; legs: MobilityLeg[]; nowAt?: string; pinnedOrderIds?: string[];
}): DailyMobilityPlan {
  const empty = (status: MobilityPlanStatus, notes: string[] = []): DailyMobilityPlan => ({
    status, stops: [], totalDriveMins: null, totalDistanceMeters: null, unlocatedStopIds: [],
    unverifiedLegs: [], conflicts: [], notes, routeIsAdvisory: true, scheduleMutated: false,
  });
  const startMs = time(input.dayStartAt);
  if (!Number.isFinite(startMs) || !validCoords(input.start) || !validDuration(input.start.durationMins))
    return empty('unverifiable', ['A valid day start and located starting point are required.']);
  const active = input.stops.filter((s) => !s.completed);
  const unlocatedStopIds = active.filter((s) => !validCoords(s)).map((s) => s.id);
  const located = active.filter(validCoords);
  const fixed = located.filter((s) => Number.isFinite(time(s.fixedStartAt))).sort((a,b) => time(a.fixedStartAt)-time(b.fixedStartAt));
  const flexible = located.filter((s) => !Number.isFinite(time(s.fixedStartAt)));
  const legMap = new Map(input.legs.map((leg) => [key(leg.fromId, leg.toId), leg]));
  const end = input.end && validCoords(input.end) ? input.end : null;
  let cursorId = input.start.id;
  let cursorMs = startMs;
  const planned: MobilityPlannedStop[] = [];
  const conflicts: DailyMobilityPlan['conflicts'] = [];
  const unverifiedLegs: string[] = [];
  let totalDriveMins = 0, totalDistanceMeters = 0, hasDistance = true, hasBaseline = false;
  const remaining = [...flexible];
  const anchors = [...fixed, ...(end ? [end] : [])];

  const append = (stop: MobilityStop, fixedAnchor: boolean) => {
    const leg = legMap.get(key(cursorId, stop.id));
    if (!leg || !validDuration(leg.durationMins) || !validDuration(stop.durationMins) || !Number.isFinite(cursorMs)) {
      unverifiedLegs.push(key(cursorId, stop.id));
      planned.push({ stop, sequence: planned.length+1, arrivalAt: null, departureAt: null,
        driveFromPreviousMins: null, waitBeforeStartMins: 0, slackBeforeFixedStartMins: null, evidence: 'unknown' });
      cursorId = stop.id;
      cursorMs = Number.NaN;
      return;
    }
    const arrivalMs = cursorMs + leg.durationMins*60000;
    const fixedMs = fixedAnchor ? time(stop.fixedStartAt) : Number.NaN;
    const waitMins = Number.isFinite(fixedMs) && arrivalMs < fixedMs ? Math.ceil((fixedMs-arrivalMs)/60000) : 0;
    const lateMins = Number.isFinite(fixedMs) && arrivalMs > fixedMs ? Math.ceil((arrivalMs-fixedMs)/60000) : 0;
    if (lateMins) conflicts.push({ stopId: stop.id, lateByMins: lateMins, reason: 'Route arrival is after the fixed commitment start.' });
    const serviceStart = Number.isFinite(fixedMs) ? Math.max(arrivalMs,fixedMs) : arrivalMs;
    const departureMs = serviceStart + stop.durationMins*60000;
    const fixedEndMs = time(stop.fixedEndAt);
    if (Number.isFinite(fixedEndMs) && departureMs > fixedEndMs)
      conflicts.push({ stopId: stop.id, lateByMins: Math.ceil((departureMs-fixedEndMs)/60000), reason: 'Stop duration extends beyond its fixed end.' });
    planned.push({ stop, sequence: planned.length+1, arrivalAt: new Date(arrivalMs).toISOString(),
      departureAt: new Date(departureMs).toISOString(), driveFromPreviousMins: leg.durationMins,
      waitBeforeStartMins: waitMins, slackBeforeFixedStartMins: Number.isFinite(fixedMs) ? Math.floor((fixedMs-arrivalMs)/60000) : null,
      evidence: leg.source });
    totalDriveMins += leg.durationMins;
    if (leg.distanceMeters == null || !Number.isFinite(leg.distanceMeters)) hasDistance = false;
    else totalDistanceMeters += leg.distanceMeters;
    if (leg.source !== 'traffic_aware') hasBaseline = true;
    cursorMs = departureMs; cursorId = stop.id;
  };

  for (let index=0; index<anchors.length; index++) {
    const anchor = anchors[index];
    const best: { value: { stops: MobilityStop[]; driveMins: number; tieBreak: string } | null } = { value: null };
    const anchorStart = time(anchor.fixedStartAt);
    const search = (
      fromId: string,
      atMs: number,
      candidates: MobilityStop[],
      path: MobilityStop[],
      driveMins: number,
    ) => {
      const finalLeg = legMap.get(key(fromId, anchor.id));
      if (Number.isFinite(atMs) && finalLeg && validDuration(finalLeg.durationMins)) {
        const arrivalAtAnchor = atMs + finalLeg.durationMins * 60000;
        if (!Number.isFinite(anchorStart) || arrivalAtAnchor <= anchorStart) {
          const totalDrive = driveMins + finalLeg.durationMins;
          const tieBreak = path.map((stop) => stop.id).join('|');
          if (!best.value || path.length > best.value.stops.length ||
              (path.length === best.value.stops.length && totalDrive < best.value.driveMins) ||
              (path.length === best.value.stops.length && totalDrive === best.value.driveMins && tieBreak < best.value.tieBreak)) {
            best.value = { stops: [...path], driveMins: totalDrive, tieBreak };
          }
        }
      }
      if (!Number.isFinite(atMs)) return;
      for (let candidateIndex = 0; candidateIndex < candidates.length; candidateIndex++) {
        const candidate = candidates[candidateIndex];
        const pinnedIndex = input.pinnedOrderIds?.indexOf(candidate.id) ?? -1;
        if (pinnedIndex > 0 && input.pinnedOrderIds!.slice(0, pinnedIndex).some((id) => candidates.some((item) => item.id === id))) continue;
        const leg = legMap.get(key(fromId, candidate.id));
        if (!leg || !validDuration(leg.durationMins) || !validDuration(candidate.durationMins)) continue;
        const arrivalAtCandidate = atMs + leg.durationMins * 60000;
        const departureAtCandidate = arrivalAtCandidate + candidate.durationMins * 60000;
        search(
          candidate.id,
          departureAtCandidate,
          candidates.filter((_, candidatePosition) => candidatePosition !== candidateIndex),
          [...path, candidate],
          driveMins + leg.durationMins,
        );
      }
    };
    search(cursorId, cursorMs, remaining, [], 0);
    const selectedStops = best.value?.stops ?? [];
    for (const stop of selectedStops) {
      append(stop, false);
      remaining.splice(remaining.findIndex((candidate) => candidate.id === stop.id), 1);
    }
    append(anchor, index < fixed.length);
  }
  if (!anchors.length && Number.isFinite(cursorMs)) {
    const best: { value: { stops: MobilityStop[]; driveMins: number; tieBreak: string } | null } = { value: null };
    const search = (fromId: string, atMs: number, candidates: MobilityStop[], path: MobilityStop[], driveMins: number) => {
      const tieBreak = path.map((stop) => stop.id).join('|');
      if (!best.value || path.length > best.value.stops.length ||
          (path.length === best.value.stops.length && driveMins < best.value.driveMins) ||
          (path.length === best.value.stops.length && driveMins === best.value.driveMins && tieBreak < best.value.tieBreak)) {
        best.value = { stops: [...path], driveMins, tieBreak };
      }
      for (let candidateIndex = 0; candidateIndex < candidates.length; candidateIndex++) {
        const candidate = candidates[candidateIndex];
        const pinnedIndex = input.pinnedOrderIds?.indexOf(candidate.id) ?? -1;
        if (pinnedIndex > 0 && input.pinnedOrderIds!.slice(0, pinnedIndex).some((id) => candidates.some((item) => item.id === id))) continue;
        const leg = legMap.get(key(fromId, candidate.id));
        if (!leg || !validDuration(leg.durationMins) || !validDuration(candidate.durationMins)) continue;
        search(
          candidate.id,
          atMs + (leg.durationMins + candidate.durationMins) * 60000,
          candidates.filter((_, candidatePosition) => candidatePosition !== candidateIndex),
          [...path, candidate],
          driveMins + leg.durationMins,
        );
      }
    };
    search(cursorId, cursorMs, remaining, [], 0);
    for (const stop of best.value?.stops ?? []) {
      append(stop, false);
      remaining.splice(remaining.findIndex((candidate) => candidate.id === stop.id), 1);
    }
  }
  if (remaining.length) {
    for (const stop of remaining) {
      if (!legMap.has(key(cursorId, stop.id))) unverifiedLegs.push(key(cursorId, stop.id));
      unverifiedLegs.push('unplaced:'+stop.id);
    }
  }
  const notes: string[] = [];
  if (unlocatedStopIds.length) notes.push('Some commitments have no confirmed coordinates and are excluded from route ordering.');
  if (remaining.length) notes.push('Some flexible stops could not be placed without missing route evidence or violating a fixed arrival.');
  if (!end) notes.push('No return anchor was supplied; drive totals cover the located stops only.');
  if (hasBaseline) notes.push('At least one leg uses baseline rather than traffic-aware duration.');
  if (unverifiedLegs.length) notes.push('Unknown route legs remain unknown; no zero-minute travel assumptions were made.');
  if (input.nowAt && Number.isFinite(time(input.nowAt)) && time(input.nowAt)>startMs) notes.push('The requested day start is earlier than the current time.');
  const status: MobilityPlanStatus = conflicts.length ? 'conflict' : unverifiedLegs.length || unlocatedStopIds.length ? 'unverifiable'
    : planned.some((p)=>p.slackBeforeFixedStartMins!=null && p.slackBeforeFixedStartMins<15) ? 'tight' : planned.length ? 'ready' : 'empty';
  return { status, stops: planned, totalDriveMins: unverifiedLegs.length ? null : totalDriveMins,
    totalDistanceMeters: unverifiedLegs.length || !hasDistance ? null : totalDistanceMeters,
    unlocatedStopIds, unverifiedLegs, conflicts, notes, routeIsAdvisory: true, scheduleMutated: false };
}
