import { assessCommitmentTransitions, type CommitmentTransition } from '@/lib/transitions/commitmentTransitions';
import { clockInTimeZone, dateInTimeZone, zonedWallTimeToIso } from '@/lib/travel/travelTime';
import type { TravelDisruptionImpact } from '@/lib/travel/travelDisruptionImpact';

type DayTask = {
  id: string;
  title: string;
  status?: string;
  intendedTime?: string | null;
  timeRole?: string | null;
  surfaceDate?: string | null;
  dueDate?: string | null;
  isCarriedForward?: boolean;
  placementState?: string;
  remainingEstimateMins?: number | null;
  durationKnown?: boolean;
  job?: { id: string; name?: string | null; location?: string | null } | null;
  place?: string | null;
};

type DayCommitment = {
  id: string;
  type: 'meeting' | 'calendar' | string;
  title: string;
  startAt: string;
  endAt: string;
  allDay?: boolean;
  jobId?: string | null;
  place?: string | null;
};

type DayJob = {
  id: string;
  name: string;
  location?: string | null;
  scheduledDate?: string | null;
};

type DayTravelStop = {
  id: string;
  title: string;
  status?: string | null;
  presence?: string | null;
  estimateMins?: number | null;
  timeType?: string | null;
  fixedTime?: string | null;
  driveMinsToNext?: number | null;
  orderIndex?: number | null;
  location?: string | null;
  job?: { id: string; name?: string | null; location?: string | null } | null;
};

type DayDisruptionSignal = {
  id: string;
  tripId: string;
  tripName: string | null;
  tripDayId: string | null;
  activityId: string | null;
  title: string;
  kind: string;
  status: 'open' | 'acknowledged';
  evidenceStatus: string;
  observedAt: string;
  impact: TravelDisruptionImpact;
};

type DayTravelContext = {
  present?: boolean;
  trip?: { id: string; name?: string | null; timeZone?: string | null; localDate?: string | null } | null;
  day?: { id: string; date: string; baseDriveMins?: number | null } | null;
  stops?: DayTravelStop[];
  disruptions?: DayDisruptionSignal[];
};

export type SequenceItem = {
  id: string;
  kind: 'task' | 'meeting' | 'calendar' | 'travel_stop';
  title: string;
  startMinute: number;
  durationMins: number | null;
  jobContext: { id: string; name: string | null; location: string | null } | null;
  place: string | null;
  routeIndex?: number;
  driveMinsToNext?: number | null;
};

export type WorkspaceDayTransitionAssessment = {
  day: string;
  timeZone: string;
  transitions: CommitmentTransition[];
  disruptions: DayDisruptionSignal[];
  sequence: SequenceItem[];
  dateOnlyJobs: Array<{ id: string; name: string; location: string | null; scheduledDate: string }>;
  evidence: {
    routeEvidence: 'saved_itinerary_when_adjacent' | 'not_assessed';
    firstWindow: 'unknown';
    missingTravelEvidenceRemainsUnknown: true;
    note: string;
  };
};

function clockMinute(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = value.match(/^(\d{1,2}):([0-5]\d)(?::[0-5]\d)?$/);
  if (!match) return null;
  const hour = Number(match[1]);
  if (hour < 0 || hour > 23) return null;
  return hour * 60 + Number(match[2]);
}

function localMinute(instant: string, timeZone: string, day: string): number | null {
  const date = new Date(instant);
  if (!Number.isFinite(date.getTime())) return null;
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(date).map((part) => [part.type, part.value]));
    if (parts.year + '-' + parts.month + '-' + parts.day !== day) return null;
    return Number(parts.hour) * 60 + Number(parts.minute);
  } catch {
    return null;
  }
}

/**
 * Assess one workspace-local day using the canonical day-read projection.
 * Date-only Jobs remain context, not clock appointments. Travel stop anchors
 * use the saved Trip-local wall clock; saved itinerary legs survive only when
 * the corresponding stops remain adjacent in both itinerary and day order.
 */
export function assessWorkspaceDayTransitions(input: {
  day: string;
  timeZone: string;
  openWork: DayTask[];
  commitments: DayCommitment[];
  jobs: DayJob[];
  travel?: DayTravelContext | null;
  disruptions?: DayDisruptionSignal[];
}): WorkspaceDayTransitionAssessment {
  const jobsById = new Map(input.jobs.map((job) => [job.id, job]));
  const sequence: SequenceItem[] = [];

  for (const task of input.openWork) {
    if (
      task.status === 'done' ||
      task.isCarriedForward ||
      task.surfaceDate && task.surfaceDate.slice(0, 10) !== input.day ||
      !task.surfaceDate && task.dueDate && task.dueDate.slice(0, 10) > input.day ||
      task.placementState !== 'timed' ||
      task.timeRole === 'conditional' ||
      task.timeRole === 'deadline'
    ) continue;
    const startMinute = clockMinute(task.intendedTime);
    if (startMinute === null) continue;
    const job = task.job?.id ? jobsById.get(task.job.id) : undefined;
    const duration = task.durationKnown && typeof task.remainingEstimateMins === 'number' &&
      Number.isFinite(task.remainingEstimateMins) && task.remainingEstimateMins >= 0
      ? task.remainingEstimateMins
      : null;
    sequence.push({
      id: task.id,
      kind: 'task',
      title: task.title,
      startMinute,
      durationMins: duration,
      jobContext: job ? { id: job.id, name: job.name, location: job.location ?? null } :
        task.job ? { id: task.job.id, name: task.job.name ?? null, location: task.job.location ?? null } : null,
      place: task.place ?? null,
    });
  }

  for (const commitment of input.commitments) {
    if (commitment.allDay) continue;
    const startMinute = localMinute(commitment.startAt, input.timeZone, input.day);
    const startMs = Date.parse(commitment.startAt);
    const endMs = Date.parse(commitment.endAt);
    if (startMinute === null || !Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) continue;
    const job = commitment.jobId ? jobsById.get(commitment.jobId) : undefined;
    sequence.push({
      id: commitment.id,
      kind: commitment.type === 'meeting' ? 'meeting' : 'calendar',
      title: commitment.title,
      startMinute,
      durationMins: Math.max(0, Math.round((endMs - startMs) / 60000)),
      jobContext: job ? { id: job.id, name: job.name, location: job.location ?? null } : null,
      place: commitment.place ?? null,
    });
  }

  const travel = input.travel;
  const tripTimeZone = travel?.trip?.timeZone;
  let tripTimeZoneValid = false;
  if (typeof tripTimeZone === 'string' && tripTimeZone.trim()) {
    try {
      new Intl.DateTimeFormat('en', { timeZone: tripTimeZone });
      tripTimeZoneValid = true;
    } catch {
      tripTimeZoneValid = false;
    }
  }
  const tripLocalDayMatches = tripTimeZoneValid && travel?.trip?.localDate === input.day && travel?.day?.date === input.day;
  if (tripLocalDayMatches) {
    for (const stop of travel?.stops ?? []) {
      if (stop.status === 'done' || stop.presence === 'all_day' || stop.timeType !== 'fixed') continue;
      const tripClockMinute = clockMinute(stop.fixedTime);
      if (tripClockMinute === null || typeof stop.fixedTime !== 'string' || typeof tripTimeZone !== 'string') continue;
      const tripInstant = zonedWallTimeToIso(input.day, stop.fixedTime, tripTimeZone);
      const tripInstantDate = new Date(tripInstant);
      if (
        dateInTimeZone(tripInstantDate, tripTimeZone) !== input.day ||
        clockInTimeZone(tripInstant, tripTimeZone) !== stop.fixedTime.slice(0, 5)
      ) continue;
      const startMinute = localMinute(tripInstant, input.timeZone, input.day);
      const routeIndex = typeof stop.orderIndex === 'number' && Number.isInteger(stop.orderIndex) && stop.orderIndex >= 0
        ? stop.orderIndex
        : undefined;
      if (startMinute === null || routeIndex === undefined) continue;
      const duration = typeof stop.estimateMins === 'number' && Number.isFinite(stop.estimateMins) && stop.estimateMins >= 0
        ? stop.estimateMins
        : null;
      const job = stop.job?.id ? jobsById.get(stop.job.id) : undefined;
      sequence.push({
        id: stop.id,
        kind: 'travel_stop',
        title: stop.title,
        startMinute,
        durationMins: duration,
        jobContext: job ? { id: job.id, name: job.name, location: job.location ?? null } :
          stop.job ? { id: stop.job.id, name: stop.job.name ?? null, location: stop.job.location ?? null } : null,
        place: stop.location ?? null,
        routeIndex,
        driveMinsToNext: stop.driveMinsToNext ?? null,
      });
    }
  }

  sequence.sort((a, b) => {
    if (a.startMinute !== b.startMinute) return a.startMinute - b.startMinute;
    if (a.kind === 'travel_stop' && b.kind === 'travel_stop') {
      return (a.routeIndex ?? Number.MAX_SAFE_INTEGER) - (b.routeIndex ?? Number.MAX_SAFE_INTEGER);
    }
    return a.id.localeCompare(b.id);
  });
  const minuteCounts = new Map<number, number>();
  for (const item of sequence) minuteCounts.set(item.startMinute, (minuteCounts.get(item.startMinute) ?? 0) + 1);
  const hasUniqueClockAnchor = (minute: number) => minuteCounts.get(minute) === 1;
  const baseDrive = tripLocalDayMatches ? travel?.day?.baseDriveMins : null;
  // These persisted columns default to zero, so zero cannot prove a verified leg.
  const baseDriveKnown = typeof baseDrive === 'number' && Number.isFinite(baseDrive) && baseDrive > 0;
  const items = sequence.map((item, index) => {
    const previous = index > 0 ? sequence[index - 1] : null;
    let incomingTravelMins: number | null = null;
    let evidenceSource: 'saved_itinerary' | undefined;
    if (item.kind === 'travel_stop') {
      if (!previous && item.routeIndex === 0 && baseDriveKnown && hasUniqueClockAnchor(item.startMinute)) {
        incomingTravelMins = baseDrive;
        evidenceSource = 'saved_itinerary';
      } else if (
        previous?.kind === 'travel_stop' &&
        previous.routeIndex !== undefined &&
        item.routeIndex === previous.routeIndex + 1 &&
        hasUniqueClockAnchor(previous.startMinute) &&
        hasUniqueClockAnchor(item.startMinute) &&
        typeof previous.driveMinsToNext === 'number' &&
        Number.isFinite(previous.driveMinsToNext) &&
        previous.driveMinsToNext > 0
      ) {
        incomingTravelMins = previous.driveMinsToNext;
        evidenceSource = 'saved_itinerary';
      }
    }
    return {
      id: item.id,
      kind: item.kind,
      fixedStartMins: item.startMinute,
      durationMins: item.durationMins,
      incomingTravelMins,
      evidenceSource,
    };
  });

  const hasSavedTravelEvidence = items.some((item) => item.evidenceSource === 'saved_itinerary');
  const transitions = assessCommitmentTransitions({ dayStartMins: null, items });
  return {
    day: input.day,
    timeZone: input.timeZone,
    transitions,
    disruptions: input.disruptions ?? travel?.disruptions ?? [],
    sequence,
    dateOnlyJobs: input.jobs
      .filter((job): job is DayJob & { scheduledDate: string } => job.scheduledDate?.slice(0, 10) === input.day)
      .map((job) => ({
        id: job.id,
        name: job.name,
        location: job.location ?? null,
        scheduledDate: job.scheduledDate,
      })),
    evidence: {
      routeEvidence: tripLocalDayMatches && hasSavedTravelEvidence ? 'saved_itinerary_when_adjacent' : 'not_assessed',
      firstWindow: 'unknown',
      missingTravelEvidenceRemainsUnknown: true,
      note: 'Fixed-time Tasks, Meetings, Calendar commitments and Trip-local Travel stops share one ordered assessment. Positive saved Travel legs are reused only when adjacent in both itinerary order and the merged day sequence. Persisted zero defaults remain unknown because the schema has no provenance flag to distinguish an explicit zero. Job dates remain date-only context. No routes are calculated; missing movement evidence remains unknown.',
    },
  };
}
