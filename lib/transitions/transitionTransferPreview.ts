import { assessCommitmentTransitions, type CommitmentTransition } from '@/lib/transitions/commitmentTransitions';
import type { SequenceItem, WorkspaceDayTransitionAssessment } from '@/lib/transitions/workspaceDayTransitions';

function counts(items: CommitmentTransition[]) {
  return items.reduce((result, item) => {
    result[item.status] += 1;
    return result;
  }, { clear: 0, tight: 0, conflict: 0, unverifiable: 0 });
}

/** Conservative source/destination simulation for a fixed commitment moving between workspace-local days. */
export function previewWorkspaceDayTransfer(
  source: WorkspaceDayTransitionAssessment,
  destination: WorkspaceDayTransitionAssessment,
  change: { targetId: string; startMinute: number; durationMins: number | null; title?: string; place?: string | null },
  fallbackMoved?: SequenceItem | null,
) {
  if (source.day === destination.day) throw new Error('A day transfer requires two different workspace-local dates.');
  if (!change.targetId.trim() || !Number.isInteger(change.startMinute) || change.startMinute < 0 || change.startMinute > 1439) throw new Error('A valid targetId and destination startMinute are required.');
  const moved = source.sequence.find((item) => item.id === change.targetId)
    ?? (fallbackMoved && fallbackMoved.id === change.targetId ? fallbackMoved : null);
  if (!moved) throw new Error('The commitment is not present in the source day.');
  const sourceSequence = source.sequence.filter((item) => item.id !== change.targetId);
  const destinationSequence = [...destination.sequence, {
    ...moved,
    startMinute: change.startMinute,
    durationMins: change.durationMins,
    title: change.title?.trim() || moved.title,
    place: change.place === undefined ? moved.place : change.place,
    routeIndex: undefined,
    driveMinsToNext: null,
  }].sort((a, b) => a.startMinute - b.startMinute || a.id.localeCompare(b.id));

  // A day transfer breaks route adjacency at both ends. Conservatively retain
  // timing anchors but do not carry route evidence across either day boundary.
  const assess = (items: typeof source.sequence) => assessCommitmentTransitions({
    dayStartMins: null,
    items: items.map((item) => ({
      id: item.id,
      kind: item.kind,
      fixedStartMins: item.startMinute,
      durationMins: item.durationMins,
      incomingTravelMins: null,
    })),
  });
  const beforeSource = source.transitions;
  const beforeDestination = destination.transitions;
  const afterSource = assess(sourceSequence);
  const afterDestination = assess(destinationSequence);
  const makeImpacts = (before: CommitmentTransition[], after: CommitmentTransition[]) => {
    const prior = new Map(before.map((item) => [item.id, item]));
    const nextIds = new Set(after.map((item) => item.id));
    const revised = after.map((item) => {
      const old = prior.get(item.id) ?? null;
      const changed = !old || old.status !== item.status || old.slackMins !== item.slackMins ||
        old.availableMins !== item.availableMins || old.evidence.status !== item.evidence.status;
      return { transitionId: item.id, before: old, after: item, changed };
    }).filter((item) => item.changed);
    const removed = before.filter((item) => !nextIds.has(item.id)).map((item) => ({
      transitionId: item.id,
      before: item,
      after: { ...item, status: 'unverifiable' as const, slackMins: null, availableMins: null, requiredMins: null, evidence: { status: 'unknown' as const, source: 'unknown' as const, durationMins: null } },
      changed: true,
      changeType: 'removed' as const,
    }));
    return [...revised, ...removed];
  };
  const days = [
    { day: source.day, role: 'source' as const, beforeStatusCounts: counts(beforeSource), projectedStatusCounts: counts(afterSource), impacts: makeImpacts(beforeSource, afterSource), dateOnlyJobs: source.dateOnlyJobs, sequence: sourceSequence.map((item) => ({ id: item.id, title: item.title })) },
    { day: destination.day, role: 'destination' as const, beforeStatusCounts: counts(beforeDestination), projectedStatusCounts: counts(afterDestination), impacts: makeImpacts(beforeDestination, afterDestination), dateOnlyJobs: destination.dateOnlyJobs, sequence: destinationSequence.map((item) => ({ id: item.id, title: item.title })) },
  ];
  const baselineStatusCounts = { clear: 0, tight: 0, conflict: 0, unverifiable: 0 };
  const projectedStatusCounts = { clear: 0, tight: 0, conflict: 0, unverifiable: 0 };
  for (const day of days) for (const key of Object.keys(baselineStatusCounts) as Array<keyof typeof baselineStatusCounts>) {
    baselineStatusCounts[key] += day.beforeStatusCounts[key];
    projectedStatusCounts[key] += day.projectedStatusCounts[key];
  }
  return {
    days,
    baselineStatusCounts,
    projectedStatusCounts,
    impacts: days.flatMap((day) => day.impacts),
    sequence: days.flatMap((day) => day.sequence),
    authority: 'preview_only' as const,
    persistedRecordsChanged: false as const,
    routeEvidence: 'invalidated_for_moved_commitment' as const,
    note: 'Both workspace-local days were assessed. The moved commitment keeps its explicit time and duration; route evidence in both affected day sequences is unknown until verified again. Date-only Jobs remain date-only and are not assigned appointment times.',
  };
}
