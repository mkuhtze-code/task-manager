/**
 * Universal operational context contract.
 *
 * A bounded, provenance-bearing snapshot shared by product surfaces and
 * reasoning engines. This layer describes what is known; it does not fetch,
 * infer, schedule, or mutate domain records.
 */

export type ContextAvailability = 'available' | 'partial' | 'unavailable';
export type ContextCompleteness = 'complete' | 'bounded' | 'partial' | 'unknown';

export type ContextProvenance = {
  source: string;
  sourceId?: string | null;
  capturedAt: string;
  asOf?: string | null;
  completeness: ContextCompleteness;
  note?: string | null;
};

export type ContextSlice<T> = {
  availability: ContextAvailability;
  items: T[];
  knownCount: number | null;
  omittedCount: number;
  provenance: ContextProvenance;
};

export type UniversalContextTask = {
  id: string;
  text: string;
  status: 'open' | 'active' | 'done' | 'partial' | 'carried' | 'skipped';
  estimateMins?: number | null;
  remainingMins?: number | null;
  surfaceDate?: string | null;
  dueDate?: string | null;
  intendedTime?: string | null;
  timeRole?: string | null;
  placementState?: string | null;
  isCarriedForward?: boolean;
  durationKnown?: boolean;
  jobId?: string | null;
  locationText?: string | null;
};

export type UniversalContextJob = {
  id: string;
  name: string;
  status?: string | null;
  locationText?: string | null;
  scheduledDate?: string | null;
};

export type UniversalContextMeeting = {
  id: string;
  text: string;
  startAt?: string | null;
  endAt?: string | null;
  durationMins?: number | null;
  status?: string | null;
  jobId?: string | null;
  locationText?: string | null;
};

export type UniversalContextCalendarItem = {
  id: string;
  title: string;
  startAt: string;
  endAt?: string | null;
  allDay?: boolean;
  locationText?: string | null;
  status?: string | null;
};

export type UniversalContextTravel = {
  tripId: string;
  tripName: string;
  intent?: 'work' | 'personal' | null;
  dayId?: string | null;
  dayDate?: string | null;
  timeZone?: string | null;
  dayStartMins?: number | null;
  dayEndMins?: number | null;
  plannedMins?: number | null;
  remainingMins?: number | null;
  baseDriveMins?: number | null;
  baseLocationText?: string | null;
  stops?: Array<{
    id: string;
    label: string;
    order?: number | null;
    startAt?: string | null;
    fixedTime?: string | null;
    timeType?: string | null;
    activityType?: string | null;
    stopKind?: string | null;
    presence?: string | null;
    jobId?: string | null;
    durationMins?: number | null;
    driveMinsToNext?: number | null;
    status?: string | null;
    locationText?: string | null;
  }>;
  omittedStops?: number;
};

export type UniversalContextEvidence = {
  id: string;
  kind: 'fact' | 'measurement' | 'observation' | 'association' | 'hypothesis' | 'correction';
  source: string;
  sourceId?: string | null;
  observedAt: string;
  validUntil?: string | null;
  confidence: 'low' | 'medium' | 'high';
  scope: 'request' | 'surface' | 'day' | 'workspace' | 'user';
  subjectId?: string | null;
  summary: string;
  refs: string[];
};

export type UniversalContextSnapshot = {
  schemaVersion: 1;
  userId: string | null;
  requestId?: string | null;
  surface: string | null;
  capturedAt: string;
  timeZone: string | null;
  budget: {
    maxItems: number;
    includedItems: number;
    truncated: boolean;
    maxTravelStops: number;
    includedTravelStops: number;
    truncatedTravelStops: boolean;
    maxEvidence: number;
    includedEvidence: number;
    omittedEvidence: number;
    evidenceTruncated: boolean;
  };
  slices: {
    tasks: ContextSlice<UniversalContextTask>;
    jobs: ContextSlice<UniversalContextJob>;
    meetings: ContextSlice<UniversalContextMeeting>;
    calendar: ContextSlice<UniversalContextCalendarItem>;
    travel: ContextSlice<UniversalContextTravel>;
  };
  evidence: UniversalContextEvidence[];
};

export type ContextSliceInput<T> = {
  items?: readonly T[] | null;
  knownCount?: number | null;
  availability?: ContextAvailability;
  provenance: ContextProvenance;
};

export type UniversalContextSnapshotInput = {
  userId: string | null;
  requestId?: string | null;
  surface?: string | null;
  capturedAt?: string;
  timeZone?: string | null;
  maxItems?: number;
  maxTravelStops?: number;
  slices: {
    tasks?: ContextSliceInput<UniversalContextTask>;
    jobs?: ContextSliceInput<UniversalContextJob>;
    meetings?: ContextSliceInput<UniversalContextMeeting>;
    calendar?: ContextSliceInput<UniversalContextCalendarItem>;
    travel?: ContextSliceInput<UniversalContextTravel>;
  };
  evidence?: readonly UniversalContextEvidence[];
};

const DEFAULT_CONTEXT_BUDGET = 240;
const MAX_CONTEXT_BUDGET = 500;
const MAX_EVIDENCE = 100;
const DEFAULT_MAX_TRAVEL_STOPS = 80;
const MAX_TRAVEL_STOPS = 160;

function boundedSlice<T>(
  input: ContextSliceInput<T> | undefined,
  remaining: number,
  capturedAt: string,
): { slice: ContextSlice<T>; consumed: number } {
  if (!input) {
    return {
      slice: {
        availability: 'unavailable',
        items: [],
        knownCount: null,
        omittedCount: 0,
        provenance: {
          source: 'not_supplied',
          capturedAt,
          completeness: 'unknown',
          note: 'This surface did not provide this context domain.',
        },
      },
      consumed: 0,
    };
  }

  const sourceItems = [...(input.items ?? [])];
  const items = sourceItems.slice(0, Math.max(0, remaining));
  const knownCount = input.knownCount === undefined ? sourceItems.length : input.knownCount;
  const omittedCount = Math.max(
    0,
    sourceItems.length - items.length,
    knownCount == null ? 0 : knownCount - items.length,
  );
  const availability = input.availability ??
    (omittedCount > 0 ? 'partial' : 'available');

  return {
    slice: {
      availability: omittedCount > 0 ? 'partial' : availability,
      items,
      knownCount,
      omittedCount,
      provenance: {
        ...input.provenance,
        completeness: omittedCount > 0 ? 'bounded' : input.provenance.completeness,
      },
    },
    consumed: items.length,
  };
}

function topUpSlice<T>(
  current: ContextSlice<T>,
  input: ContextSliceInput<T> | undefined,
  remaining: number,
): { slice: ContextSlice<T>; consumed: number } {
  if (!input || remaining <= 0) return { slice: current, consumed: 0 };
  const sourceItems = [...(input.items ?? [])];
  const extraItems = sourceItems.slice(current.items.length, current.items.length + remaining);
  const included = current.items.length + extraItems.length;
  const knownCount = input.knownCount === undefined ? sourceItems.length : input.knownCount;
  const omittedCount = Math.max(0, sourceItems.length - included, knownCount == null ? 0 : knownCount - included);
  return {
    slice: {
      ...current,
      items: [...current.items, ...extraItems],
      knownCount,
      omittedCount,
      availability: omittedCount > 0 ? 'partial' : input.availability ?? current.availability,
      provenance: {
        ...input.provenance,
        completeness: omittedCount > 0 ? 'bounded' : input.provenance.completeness,
      },
    },
    consumed: extraItems.length,
  };
}

/**
 * Build a deterministic snapshot under a strict aggregate item budget.
 * Domain records are passed in by an authenticated surface/service; this
 * function never performs I/O and never treats omitted data as absent.
 */
export function buildUniversalContextSnapshot(
  input: UniversalContextSnapshotInput,
): UniversalContextSnapshot {
  const capturedAt = input.capturedAt ?? new Date().toISOString();
  const requestedMaxItems = input.maxItems == null || !Number.isFinite(input.maxItems)
    ? DEFAULT_CONTEXT_BUDGET
    : Math.floor(input.maxItems);
  const maxItems = Math.min(MAX_CONTEXT_BUDGET, Math.max(1, requestedMaxItems));
  // Reserve a share for every domain before filling any one slice. A large
  // open-task ledger must not crowd out meetings, calendar or Travel context.
  let remainingBudget = maxItems;
  const reserve = (share: number, roundUp = false) => {
    const requested = roundUp ? Math.ceil(maxItems * share) : Math.floor(maxItems * share);
    const amount = Math.min(remainingBudget, requested);
    remainingBudget -= amount;
    return amount;
  };
  const tasks = boundedSlice(input.slices.tasks, reserve(0.4, true), capturedAt);
  const meetings = boundedSlice(input.slices.meetings, reserve(0.15, true), capturedAt);
  const calendar = boundedSlice(input.slices.calendar, reserve(0.15), capturedAt);
  const travel = boundedSlice(input.slices.travel, reserve(0.15), capturedAt);
  const jobs = boundedSlice(input.slices.jobs, remainingBudget, capturedAt);

  // Reclaim unused reservations and distribute the spare budget to domains
  // with additional records, still respecting the shared total ceiling.
  let spareBudget = maxItems - (
    tasks.consumed + meetings.consumed + calendar.consumed + travel.consumed + jobs.consumed
  );
  const topUp = <T>(target: { slice: ContextSlice<T>; consumed: number }, source: ContextSliceInput<T> | undefined) => {
    if (spareBudget <= 0) return;
    const topped = topUpSlice(target.slice, source, spareBudget);
    target.slice = topped.slice;
    target.consumed += topped.consumed;
    spareBudget -= topped.consumed;
  };
  topUp(tasks, input.slices.tasks);
  topUp(meetings, input.slices.meetings);
  topUp(calendar, input.slices.calendar);
  topUp(travel, input.slices.travel);
  topUp(jobs, input.slices.jobs);

  // Travel records contain nested itinerary stops. Bound those independently
  // so one unusually large trip cannot bypass the aggregate record budget.
  const requestedMaxTravelStops = input.maxTravelStops == null || !Number.isFinite(input.maxTravelStops)
    ? DEFAULT_MAX_TRAVEL_STOPS
    : Math.floor(input.maxTravelStops);
  const maxTravelStops = Math.min(MAX_TRAVEL_STOPS, Math.max(0, requestedMaxTravelStops));
  let travelStopsRemaining = maxTravelStops;
  let includedTravelStops = 0;
  let omittedTravelStops = 0;
  const boundedTravelItems = travel.slice.items.map((trip) => {
    const sourceStops = trip.stops ?? [];
    const stops = sourceStops.slice(0, travelStopsRemaining);
    travelStopsRemaining -= stops.length;
    includedTravelStops += stops.length;
    const omittedStops = Math.max(0, sourceStops.length - stops.length);
    omittedTravelStops += omittedStops;
    return { ...trip, stops, omittedStops };
  });
  if (omittedTravelStops > 0) {
    travel.slice = {
      ...travel.slice,
      items: boundedTravelItems,
      availability: 'partial',
      provenance: {
        ...travel.slice.provenance,
        completeness: 'bounded',
        note: [travel.slice.provenance.note, `${omittedTravelStops} itinerary stop(s) omitted by the nested Travel context budget.`].filter(Boolean).join(' '),
      },
    };
  } else if (boundedTravelItems.length) {
    travel.slice = { ...travel.slice, items: boundedTravelItems };
  }
  const includedItems = tasks.consumed + meetings.consumed + calendar.consumed + travel.consumed + jobs.consumed;
  const includedEvidence = Math.min(input.evidence?.length ?? 0, MAX_EVIDENCE);
  const omittedEvidence = Math.max(0, (input.evidence?.length ?? 0) - includedEvidence);
  return {
    schemaVersion: 1,
    userId: input.userId,
    requestId: input.requestId ?? null,
    surface: input.surface ?? null,
    capturedAt,
    timeZone: input.timeZone ?? null,
    budget: {
      maxItems,
      includedItems,
      truncated: [
        tasks.slice.omittedCount, meetings.slice.omittedCount,
        calendar.slice.omittedCount, travel.slice.omittedCount, jobs.slice.omittedCount,
        omittedTravelStops,
        omittedEvidence,
      ].some(count => count > 0),
      maxTravelStops,
      includedTravelStops,
      truncatedTravelStops: omittedTravelStops > 0,
      maxEvidence: MAX_EVIDENCE,
      includedEvidence,
      omittedEvidence,
      evidenceTruncated: omittedEvidence > 0,
    },
    slices: {
      tasks: tasks.slice,
      jobs: jobs.slice,
      meetings: meetings.slice,
      calendar: calendar.slice,
      travel: travel.slice,
    },
    evidence: [...(input.evidence ?? [])].slice(0, MAX_EVIDENCE),
  };
}

/** Explicit legacy adapter: only supplied interaction context is promoted. */
export function snapshotFromInteractionContext(input: {
  userId: string | null;
  surface?: string | null;
  capturedAt?: string;
  jobs?: readonly UniversalContextJob[];
  meetings?: readonly UniversalContextMeeting[];
  openTaskCount?: number;
  travel?: UniversalContextTravel | null;
}): UniversalContextSnapshot {
  const capturedAt = input.capturedAt ?? new Date().toISOString();
  const provenance = (source: string, completeness: ContextCompleteness = 'partial'): ContextProvenance => ({
    source, capturedAt, completeness,
    note: 'Legacy interaction context; this is not a complete workspace read.',
  });
  return buildUniversalContextSnapshot({
    userId: input.userId,
    surface: input.surface,
    capturedAt,
    slices: {
      tasks: {
        items: [], knownCount: input.openTaskCount ?? null, availability: 'partial',
        provenance: provenance('interaction.openTaskCount'),
      },
      jobs: {
        items: input.jobs ?? [], knownCount: input.jobs?.length ?? null,
        availability: input.jobs ? 'available' : 'unavailable',
        provenance: provenance('interaction.jobs'),
      },
      meetings: {
        items: input.meetings ?? [], knownCount: input.meetings?.length ?? null,
        availability: input.meetings ? 'available' : 'unavailable',
        provenance: provenance('interaction.meetings'),
      },
      travel: input.travel ? {
        items: [input.travel], knownCount: 1, availability: 'available',
        provenance: provenance('interaction.travel'),
      } : {
        items: [], knownCount: null, availability: 'unavailable',
        provenance: provenance('interaction.travel'),
      },
      calendar: {
        items: [], knownCount: null, availability: 'unavailable',
        provenance: provenance('interaction.calendar'),
      },
    },
  });
}
