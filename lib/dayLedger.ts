import type { Task } from '@/lib/taskTypes';
import type { LiveDayPlan, LiveFitLabel } from '@/lib/thinking/v3/liveDay';

/**
 * Read-only, versioned context for humans and external planners.
 * This is a projection of the authoritative working-day model, not a task store.
 */
export type DayLedgerContext = {
  schemaVersion: 1;
  authority: 'read_only';
  day: string;
  timeZone: string | null;
  generatedAt: string;
  capacity: {
    availableMins: number;
    remainingWorkMins: number;
    placedTaskMins: number;
    status: LiveDayPlan['status'];
    freeWindows: Array<{ startAt: string; endAt: string; minutes: number }>;
  };
  commitments: Array<{
    id: string;
    title: string;
    startAt: string;
    endAt: string;
    allDay: boolean;
    jobId: string | null;
    placeId: string | null;
    place: string | null;
  }>;
  openWork: Array<{
    id: string;
    title: string;
    status: 'pending' | 'active';
    remainingMins: number;
    durationKnown: boolean;
    dueDate: string | null;
    intendedTime: string | null;
    timeRole: Task['time_role'] | null;
    jobId: string | null;
    jobName: string | null;
    placeId: string | null;
    place: string | null;
    fit: LiveFitLabel;
    fitReason: string;
    behaviourReason: string | null;
    geometryReason: string | null;
    behaviouralDisposition: 'protected' | 'same_day' | 'defer_candidate' | 'blocked' | 'waiting' | 'unresolved';
    geometry: 'packed' | 'pack_overflow' | 'blocked' | 'not_projected';
    preferredDayPart: 'morning' | 'midday' | 'afternoon' | 'evening' | null;
    projectedStartAt: string | null;
    projectedEndAt: string | null;
  }>;
  writeContract: {
    reviewRequired: true;
    proposalShape: 'CaptureProposalItem[]';
    commitAuthority: 'commitCaptureProposals';
    autonomousMutation: false;
  };
};

type LedgerTask = Pick<
  Task,
  | 'id'
  | 'text'
  | 'status'
  | 'estimate_mins'
  | 'surface_date'
  | 'due_date'
  | 'intended_time'
  | 'time_role'
  | 'job_id'
  | 'location_text'
>;

export function buildDayLedgerContext(input: {
  day: string;
  timeZone?: string | null;
  tasks: LedgerTask[];
  plan: LiveDayPlan;
  commitments?: Array<{
    id: string;
    title: string;
    start_at: string;
    end_at: string;
    all_day: boolean;
    job_id?: string | null;
    location_text?: string | null;
  }>;
  jobs?: Array<{ id: string; name: string }>;
  places?: Array<{ id: string; name: string; keywords?: string[] }>;
}): DayLedgerContext {
  const jobs = new Map((input.jobs ?? []).map((job) => [job.id, job.name]));
  const normalizePlace = (value: string) => value.trim().toLowerCase();
  const placeIdFor = (value: string | null | undefined): string | null => {
    if (!value?.trim()) return null;
    const key = normalizePlace(value);
    const matches = (input.places ?? []).filter((place) =>
      [place.name, ...(place.keywords ?? [])].some((candidate) =>
        normalizePlace(candidate) === key
      )
    );
    return matches.length === 1 ? matches[0].id : null;
  };
  const openWork = input.tasks
    .filter((task) => task.status !== 'done')
    .filter((task) => {
      const surfaceDate = task.surface_date?.slice(0, 10);
      return !surfaceDate || !/^\d{4}-\d{2}-\d{2}$/.test(surfaceDate) || surfaceDate <= input.day;
    })
    .map((task) => {
      const planned = input.plan.byId[task.id];
      const conditional = task.time_role === 'conditional';
      const fit = planned?.fitLabel ?? 'Not enough evidence';
      const behaviouralDisposition: DayLedgerContext['openWork'][number]['behaviouralDisposition'] =
        conditional ? 'waiting'
          : fit === 'Protected' ? 'protected'
          : fit === 'Fits well' || fit === 'Fits' ? 'same_day'
          : fit === 'Can move' || fit === 'Likely later' ? 'defer_candidate'
          : fit === 'Blocked' ? 'blocked'
          : 'unresolved';
      const geometry: DayLedgerContext['openWork'][number]['geometry'] =
        conditional || !planned?.durationKnown ? 'not_projected'
          : fit === 'Blocked' ? 'blocked'
          : planned.inWindow ? 'packed'
          : input.plan.pack.overflowIds.includes(task.id) ? 'pack_overflow'
          : 'not_projected';
      return {
        id: task.id,
        title: task.text,
        status: task.status === 'active' ? ('active' as const) : ('pending' as const),
        remainingMins: Math.max(0, Math.round(planned?.estimatedRemainingMins ?? 0)),
        durationKnown: planned?.durationKnown ?? task.estimate_mins > 0,
        dueDate: task.due_date ?? null,
        intendedTime: task.intended_time ?? null,
        timeRole: task.time_role ?? null,
        jobId: task.job_id ?? null,
        jobName: task.job_id ? jobs.get(task.job_id) ?? null : null,
        placeId: placeIdFor(task.location_text),
        place: task.location_text ?? null,
        fit,
        fitReason: planned?.reason ?? 'No live fit decision is available.',
        behaviourReason: planned?.behaviourReason ?? null,
        geometryReason: planned?.geometryReason ?? null,
        behaviouralDisposition,
        geometry,
        preferredDayPart: planned?.preferredDayPart ?? null,
        projectedStartAt: planned?.projectedStartMs != null ? new Date(planned.projectedStartMs).toISOString() : null,
        projectedEndAt: planned?.projectedEndMs != null ? new Date(planned.projectedEndMs).toISOString() : null,
      };
    });

  return {
    schemaVersion: 1,
    authority: 'read_only',
    day: input.day,
    timeZone: input.timeZone ?? null,
    generatedAt: input.plan.now.toISOString(),
    capacity: {
      availableMins: Math.max(0, Math.round(input.plan.availableMins)),
      remainingWorkMins: Math.max(0, Math.round(input.plan.remainingWorkMins)),
      placedTaskMins: Math.max(0, Math.round(input.plan.plannedTaskMins)),
      status: input.plan.status,
      freeWindows: input.plan.freeWindows.map((window) => ({
        startAt: new Date(window.startMs).toISOString(),
        endAt: new Date(window.endMs).toISOString(),
        minutes: Math.max(0, Math.round(window.mins)),
      })),
    },
    commitments: (input.commitments ?? []).map((commitment) => ({
      id: commitment.id,
      title: commitment.title,
      startAt: commitment.start_at,
      endAt: commitment.end_at,
      allDay: commitment.all_day,
      jobId: commitment.job_id ?? null,
      placeId: placeIdFor(commitment.location_text),
      place: commitment.location_text ?? null,
    })),
    openWork,
    writeContract: {
      reviewRequired: true,
      proposalShape: 'CaptureProposalItem[]',
      commitAuthority: 'commitCaptureProposals',
      autonomousMutation: false,
    },
  };
}
