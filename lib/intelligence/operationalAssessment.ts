import type { UniversalContextSnapshot } from '@/lib/cpu/context/contract';
import { assessWorkspaceDayTransitions } from '@/lib/transitions/workspaceDayTransitions';

export type UniversalOperationalAssessment = {
  schemaVersion: 1;
  authority: 'read_only';
  day: string;
  timeZone: string;
  coverage: {
    status: 'complete' | 'partial' | 'unavailable';
    complete: boolean;
    domains: Record<string, { availability: 'available' | 'partial' | 'unavailable'; knownCount: number | null; loadedCount: number; omittedCount: number }>;
  };
  summary: {
    status: 'clear' | 'attention' | 'incomplete';
    fixedCommitments: number;
    overlapConflicts: number;
    transitionConflicts: number;
    unverifiableTransitions: number;
    linkedRecords: number;
    unresolvedJobLinks: number;
  };
  timeline: Array<{ id: string; kind: string; title: string; startMinute: number; durationMins: number | null; jobId: string | null; location: string | null }>;
  transitions: Array<{ id: string; fromId: string; toId: string; status: string; availableMins: number | null; requiredMins: number | null; slackMins: number | null; evidence: 'known' | 'unknown' }>;
  conflicts: Array<{ id: string; kind: 'overlap' | 'transition'; severity: 'conflict' | 'unverifiable'; affectedIds: string[]; overlapMins?: number; transitionId?: string; explanation: string }>;
  relationships: Array<{ sourceId: string; sourceKind: 'task' | 'meeting' | 'travel_stop'; targetId: string; targetKind: 'job'; evidence: 'stored_foreign_key' }>;
  unresolvedJobLinks: Array<{ sourceId: string; sourceKind: 'task' | 'meeting' | 'travel_stop'; targetId: string; reason: 'target_not_in_complete_job_slice' }>;
  dateOnlyJobs: Array<{ id: string; name: string; location: string | null; scheduledDate: string }>;
  evidence: { routeEvidence: 'saved_itinerary_when_adjacent' | 'not_assessed'; missingTravelEvidenceRemainsUnknown: true; note: string };
  notes: string[];
};

function addMinutes(instant: string, minutes: number): string | null {
  const time = Date.parse(instant);
  return Number.isFinite(time) && Number.isFinite(minutes) && minutes > 0
    ? new Date(time + minutes * 60000).toISOString()
    : null;
}

/** Deterministic coordination over one bounded snapshot. Never fetches or mutates. */
export function buildUniversalOperationalAssessment(
  snapshot: UniversalContextSnapshot,
  input: { day: string; timeZone: string },
): UniversalOperationalAssessment {
  const { tasks, jobs, meetings, calendar, travel } = snapshot.slices;
  const jobById = new Map(jobs.items.map((job) => [job.id, job]));
  const openWork = tasks.items.map((task) => ({
    id: task.id, title: task.text, status: task.status,
    intendedTime: task.intendedTime ?? null, timeRole: task.timeRole ?? null,
    surfaceDate: task.surfaceDate ?? null, dueDate: task.dueDate ?? null,
    isCarriedForward: task.isCarriedForward ?? false,
    placementState: task.placementState ?? (task.intendedTime ? 'timed' : 'flexible'),
    remainingEstimateMins: task.remainingMins ?? task.estimateMins ?? null,
    durationKnown: task.durationKnown ?? (task.remainingMins != null || task.estimateMins != null),
    job: task.jobId ? { id: task.jobId, name: jobById.get(task.jobId)?.name ?? null,
      location: jobById.get(task.jobId)?.locationText ?? task.locationText ?? null } : null,
    place: task.locationText ?? null,
  }));
  const commitmentRows = [
    ...meetings.items
      .filter((item) => !['cancelled', 'completed', 'no_show'].includes((item.status ?? '').toLowerCase()))
      .filter((item) => Boolean(item.startAt) && (item.durationMins ?? 0) > 0)
      .map((item) => ({
        id: item.id, type: 'meeting', title: item.text, startAt: item.startAt!,
        endAt: item.endAt ?? addMinutes(item.startAt!, item.durationMins!) ?? item.startAt!,
        allDay: false, jobId: item.jobId ?? null, place: item.locationText ?? null,
      })),
    ...calendar.items
      .filter((item) => !['cancelled', 'declined'].includes((item.status ?? '').toLowerCase()))
      .map((item) => ({
        id: item.id, type: 'calendar', title: item.title, startAt: item.startAt,
        endAt: item.endAt ?? item.startAt, allDay: item.allDay ?? false,
        jobId: null, place: item.locationText ?? null,
      })),
  ];
  const activeTravel = travel.items[0] ?? null;
  const workspace = assessWorkspaceDayTransitions({
    day: input.day, timeZone: input.timeZone, openWork, commitments: commitmentRows,
    jobs: jobs.items.map((job) => ({
      id: job.id, name: job.name, location: job.locationText ?? null,
      scheduledDate: job.scheduledDate ?? null,
    })),
    travel: activeTravel ? {
      present: true,
      trip: { id: activeTravel.tripId, name: activeTravel.tripName,
        timeZone: activeTravel.timeZone ?? input.timeZone, localDate: activeTravel.dayDate ?? input.day },
      day: { id: activeTravel.dayId ?? activeTravel.tripId,
        date: activeTravel.dayDate ?? input.day, baseDriveMins: activeTravel.baseDriveMins ?? null },
      stops: (activeTravel.stops ?? []).map((stop, index) => ({
        id: stop.id, title: stop.label, status: stop.status ?? null, presence: stop.presence ?? null,
        estimateMins: stop.durationMins ?? null, timeType: stop.timeType ?? null,
        fixedTime: stop.fixedTime ?? null, driveMinsToNext: stop.driveMinsToNext ?? null,
        orderIndex: stop.order ?? index, location: stop.locationText ?? null,
        job: stop.jobId ? { id: stop.jobId, name: jobById.get(stop.jobId)?.name ?? null,
          location: jobById.get(stop.jobId)?.locationText ?? null } : null,
      })),
    } : null,
  });

  const timeline = workspace.sequence.map((item) => ({
    id: item.id, kind: item.kind, title: item.title, startMinute: item.startMinute,
    durationMins: item.durationMins, jobId: item.jobContext?.id ?? null,
    location: item.place ?? item.jobContext?.location ?? null,
  }));
  const conflicts: UniversalOperationalAssessment['conflicts'] = [];
  for (let left = 0; left < timeline.length; left += 1) {
    const current = timeline[left];
    const currentHasDuration = current.durationMins != null;
    const currentEnd = currentHasDuration ? current.startMinute + (current.durationMins as number) : current.startMinute;
    for (let right = left + 1; right < timeline.length; right += 1) {
      const next = timeline[right];
      if (currentHasDuration && next.startMinute >= currentEnd) break;
      if (!currentHasDuration && next.startMinute > current.startMinute) break;
      const overlapMins = currentHasDuration
        ? Math.max(0, Math.min(currentEnd, next.startMinute + (next.durationMins ?? 0)) - next.startMinute)
        : 0;
      conflicts.push({
        id: 'overlap:' + current.id + ':' + next.id, kind: 'overlap', severity: 'conflict',
        affectedIds: [current.id, next.id], overlapMins,
        explanation: overlapMins > 0
          ? current.title + ' overlaps ' + next.title + ' by ' + overlapMins + ' minutes.'
          : current.title + ' starts at the same time as ' + next.title + '.',
      });
    }
  }
  const transitions = workspace.transitions.map((item) => ({
    id: item.id, fromId: item.from.id, toId: item.to.id, status: item.status,
    availableMins: item.availableMins, requiredMins: item.requiredMins,
    slackMins: item.slackMins, evidence: item.evidence.status,
  }));
  for (const item of transitions) {
    if (item.status === 'conflict') conflicts.push({
      id: 'transition:' + item.id, kind: 'transition', severity: 'conflict',
      affectedIds: [item.fromId, item.toId], transitionId: item.id,
      explanation: 'The verified movement requirement does not fit the available transition window.',
    });
    else if (item.status === 'unverifiable') conflicts.push({
      id: 'transition:' + item.id, kind: 'transition', severity: 'unverifiable',
      affectedIds: [item.fromId, item.toId], transitionId: item.id,
      explanation: 'Movement feasibility cannot be verified because timing or route evidence is incomplete.',
    });
  }

  const relationships: UniversalOperationalAssessment['relationships'] = [];
  const unresolvedJobLinks: UniversalOperationalAssessment['unresolvedJobLinks'] = [];
  const link = (sourceId: string, sourceKind: 'task' | 'meeting' | 'travel_stop', targetId?: string | null) => {
    if (!targetId) return;
    if (jobById.has(targetId)) relationships.push({
      sourceId, sourceKind, targetId, targetKind: 'job', evidence: 'stored_foreign_key',
    });
    else if (jobs.availability === 'available' && jobs.knownCount != null && jobs.omittedCount === 0) {
      unresolvedJobLinks.push({ sourceId, sourceKind, targetId, reason: 'target_not_in_complete_job_slice' });
    }
  };
  tasks.items.forEach((item) => link(item.id, 'task', item.jobId));
  meetings.items.forEach((item) => link(item.id, 'meeting', item.jobId));
  (activeTravel?.stops ?? []).forEach((item) => link(item.id, 'travel_stop', item.jobId));

  const domains = { tasks, jobs, meetings, calendar, travel };
  const domainCoverage = Object.fromEntries(Object.entries(domains).map(([name, slice]) => [name, {
    availability: slice.availability, knownCount: slice.knownCount,
    loadedCount: slice.items.length, omittedCount: slice.omittedCount,
  }]));
  const complete = Object.values(domains).every((slice) =>
    slice.availability === 'available' && slice.omittedCount === 0 &&
    slice.knownCount != null && slice.knownCount === slice.items.length
  );
  const anyAvailable = Object.values(domains).some((slice) => slice.availability !== 'unavailable');
  const coverageStatus = complete ? 'complete' : anyAvailable ? 'partial' : 'unavailable';
  const overlapConflicts = conflicts.filter((item) => item.kind === 'overlap').length;
  const transitionConflicts = conflicts.filter((item) => item.kind === 'transition' && item.severity === 'conflict').length;
  const unverifiableTransitions = conflicts.filter((item) => item.kind === 'transition' && item.severity === 'unverifiable').length;
  return {
    schemaVersion: 1, authority: 'read_only', day: input.day, timeZone: input.timeZone,
    coverage: { status: coverageStatus, complete, domains: domainCoverage },
    summary: {
      status: coverageStatus !== 'complete' ? 'incomplete' : conflicts.some((item) => item.severity === 'conflict') ? 'attention' : 'clear',
      fixedCommitments: timeline.length, overlapConflicts, transitionConflicts, unverifiableTransitions,
      linkedRecords: relationships.length, unresolvedJobLinks: unresolvedJobLinks.length,
    },
    timeline, transitions, conflicts, relationships, unresolvedJobLinks,
    dateOnlyJobs: workspace.dateOnlyJobs,
    evidence: { routeEvidence: workspace.evidence.routeEvidence,
      missingTravelEvidenceRemainsUnknown: true, note: workspace.evidence.note },
    notes: [
      'Read-only coordination across bounded Tasks, Jobs, Meetings, Calendar and Travel context.',
      'Explicit fixed-time overlaps are conflicts; unverifiable movement is reported separately.',
      'Unknown route evidence is never treated as a zero-minute journey.',
      'Partial, restricted or truncated domains cannot establish that a domain is empty.',
      'No records were created, revised, reordered or deleted.',
    ],
  };
}
