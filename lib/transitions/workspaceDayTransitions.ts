import { assessCommitmentTransitions, type CommitmentTransition } from '@/lib/transitions/commitmentTransitions';

type DayTask = {
  id: string;
  title: string;
  status?: string;
  intendedTime?: string | null;
  timeRole?: string | null;
  surfaceDate?: string | null;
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

export type WorkspaceDayTransitionAssessment = {
  day: string;
  timeZone: string;
  transitions: CommitmentTransition[];
  sequence: Array<{
    id: string;
    kind: 'task' | 'meeting' | 'calendar';
    title: string;
    startMinute: number;
    durationMins: number | null;
    jobContext: { id: string; name: string | null; location: string | null } | null;
    place: string | null;
  }>;
  dateOnlyJobs: Array<{ id: string; name: string; location: string | null; scheduledDate: string }>;
  evidence: {
    routeEvidence: 'not_assessed';
    firstWindow: 'unknown';
    missingTravelEvidenceRemainsUnknown: true;
    note: string;
  };
};

function clockMinute(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match = value.match(/^(\\d{1,2}):([0-5]\\d)(?::[0-5]\\d)?$/);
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
 * Assess the fixed-time workspace day for MCP from the canonical day-read
 * projection. Job dates remain date-only context; they are never promoted to
 * clock appointments. Travel route feasibility remains owned by the
 * trip-local Travel assessment until its exact stop anchors are available in
 * the shared day projection.
 */
export function assessWorkspaceDayTransitions(input: {
  day: string;
  timeZone: string;
  openWork: DayTask[];
  commitments: DayCommitment[];
  jobs: DayJob[];
}): WorkspaceDayTransitionAssessment {
  const jobsById = new Map(input.jobs.map((job) => [job.id, job]));
  const sequence: WorkspaceDayTransitionAssessment['sequence'] = [];

  for (const task of input.openWork) {
    if (
      task.status === 'done' ||
      task.isCarriedForward ||
      task.surfaceDate && task.surfaceDate.slice(0, 10) !== input.day ||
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

  sequence.sort((a, b) => a.startMinute - b.startMinute || a.id.localeCompare(b.id));
  const transitions = assessCommitmentTransitions({
    dayStartMins: null,
    items: sequence.map((item) => ({
      id: item.id,
      kind: item.kind,
      fixedStartMins: item.startMinute,
      durationMins: item.durationMins,
      incomingTravelMins: null,
    })),
  });

  return {
    day: input.day,
    timeZone: input.timeZone,
    transitions,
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
      routeEvidence: 'not_assessed',
      firstWindow: 'unknown',
      missingTravelEvidenceRemainsUnknown: true,
      note: 'This assessment uses fixed-time Tasks, Meetings and Calendar commitments only. Job dates are date-only context, not appointments. It does not calculate routes; use dokkit_assess_travel_day for saved Trip-local route evidence. Unknown movement remains unknown.',
    },
  };
}
