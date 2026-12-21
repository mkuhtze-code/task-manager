import { assessCommitmentTransitions, type CommitmentTransition, type CommitmentTransitionInput } from '@/lib/transitions/commitmentTransitions';
import type { WorkspaceDayTransitionAssessment } from '@/lib/transitions/workspaceDayTransitions';

export type DayChangePreviewInput =
  | { operation: 'create'; proposalId: string; kind: 'task' | 'meeting' | 'calendar'; title: string; startMinute: number; durationMins: number | null; place?: string | null }
  | { operation: 'update'; targetId: string; startMinute: number; durationMins?: number | null; title?: string; place?: string | null };

export type DayOverlap = {
  idA: string; titleA: string; idB: string; titleB: string;
  startMinute: number; endMinute: number; overlapMins: number;
};

export function findSequenceOverlaps(items: Array<{ id: string; title: string; startMinute: number; durationMins: number | null }>): DayOverlap[] {
  const overlaps: DayOverlap[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const current = items[i];
    if (typeof current.durationMins !== 'number' || current.durationMins <= 0) continue;
    const end = current.startMinute + current.durationMins;
    for (let j = i + 1; j < items.length; j += 1) {
      const next = items[j];
      if (next.startMinute >= end) break;
      if (typeof next.durationMins === 'number' && next.durationMins <= 0) continue;
      const overlapMins = Math.min(end, next.startMinute + (next.durationMins ?? 0)) - next.startMinute;
      if (overlapMins > 0) {
        overlaps.push({
          idA: current.id, titleA: current.title, idB: next.id, titleB: next.title,
          startMinute: next.startMinute, endMinute: next.startMinute + overlapMins, overlapMins,
        });
      }
    }
  }
  return overlaps;
}

export type DayChangeImpact = {
  transitionId: string;
  before: CommitmentTransition | null;
  after: CommitmentTransition;
  changed: boolean;
};

function validMinute(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value < 1440;
}

/** Deterministic, read-only simulation. It never writes, reorders, or invents routes. */
export function previewWorkspaceDayChange(baseline: WorkspaceDayTransitionAssessment, change: DayChangePreviewInput) {
  if (!validMinute(change.startMinute)) throw new Error('startMinute must be a local minute between 0 and 1439.');
  if (change.operation === 'create' &&
      (typeof change.proposalId !== 'string' || !change.proposalId.trim() || change.proposalId.length > 100 ||
       !['task','meeting','calendar'].includes(change.kind) || typeof change.title !== 'string' || !change.title.trim() || change.title.length > 300)) {
    throw new Error('A new commitment preview requires a valid proposalId, kind and title.');
  }
  if (change.operation === 'update' &&
      (typeof change.targetId !== 'string' || !change.targetId.trim() || change.targetId.length > 100 ||
       (change.title !== undefined && (typeof change.title !== 'string' || change.title.length > 300)))) {
    throw new Error('A revision preview requires a valid targetId and optional title.');
  }
  if (change.place !== undefined && change.place !== null &&
      (typeof change.place !== 'string' || change.place.length > 500)) throw new Error('place must be a string of at most 500 characters, null, or omitted.');

  if (change.operation === 'create' && (!change.proposalId.trim() || !change.title.trim())) throw new Error('A proposalId and title are required for a new commitment.');
  if (change.durationMins !== null && change.durationMins !== undefined &&
      (!Number.isFinite(change.durationMins) || change.durationMins < 0 || change.durationMins > 1440)) {
    throw new Error('durationMins must be between 0 and 1440, or null when unknown.');
  }

  const originalById = new Map(baseline.sequence.map((item) => [item.id, item]));
  let changedId: string;
  let sequence = baseline.sequence.map((item) => ({ ...item }));
  if (change.operation === 'create') {
    changedId = 'preview:' + change.proposalId;
    if (originalById.has(changedId)) throw new Error('proposalId already exists in this preview.');
    sequence.push({
      id: changedId, kind: change.kind, title: change.title.trim(), startMinute: change.startMinute,
      durationMins: change.durationMins, jobContext: null, place: change.place ?? null,
    });
  } else {
    changedId = change.targetId;
    const target = sequence.find((item) => item.id === change.targetId);
    if (!target) throw new Error('The target commitment is not present in this day assessment.');
    sequence = sequence.map((item) => item.id !== change.targetId ? item : ({
      ...item, title: change.title?.trim() || item.title, startMinute: change.startMinute,
      durationMins: change.durationMins === undefined ? item.durationMins : change.durationMins,
      place: change.place === undefined ? item.place : change.place,
    }));
  }
  sequence.sort((a, b) => a.startMinute - b.startMinute ||
    (a.kind === 'travel_stop' && b.kind === 'travel_stop'
      ? (a.routeIndex ?? Number.MAX_SAFE_INTEGER) - (b.routeIndex ?? Number.MAX_SAFE_INTEGER)
      : a.id.localeCompare(b.id)));

  const beforeById = new Map(baseline.transitions.map((transition) => [transition.to.id, transition]));
  const originalPredecessor = new Map<string, string | null>();
  for (const transition of baseline.transitions) originalPredecessor.set(transition.to.id, transition.from.kind === 'base' ? null : transition.from.id);
  const items: CommitmentTransitionInput[] = sequence.map((item, index) => {
    const previous = index > 0 ? sequence[index - 1] : null;
    const saved = beforeById.get(item.id);
    const sameAdjacency = (previous?.id ?? null) === originalPredecessor.get(item.id);
    const originalItem = originalById.get(item.id);
    const originalPrevious = previous ? originalById.get(previous.id) : null;
    const locationStillGrounded = Boolean(originalItem) && originalItem!.place === item.place &&
      (!previous || Boolean(originalPrevious && originalPrevious.place === previous.place));
    const preserveEvidence = sameAdjacency && locationStillGrounded;
    const known = preserveEvidence && saved?.evidence.status === 'known';
    return {
      id: item.id, kind: item.kind, fixedStartMins: item.startMinute, durationMins: item.durationMins,
      incomingTravelMins: known ? saved!.evidence.durationMins : null,
      evidenceSource: known ? saved!.evidence.source as CommitmentTransitionInput['evidenceSource'] : undefined,
    };
  });
  const after = assessCommitmentTransitions({ dayStartMins: null, items });
  const beforeByTransitionId = new Map(baseline.transitions.map((transition) => [transition.id, transition]));
  const impacts: DayChangeImpact[] = after.map((transition) => {
    const before = beforeByTransitionId.get(transition.id) ?? null;
    const changed = !before || before.status !== transition.status || before.slackMins !== transition.slackMins ||
      before.availableMins !== transition.availableMins || before.evidence.durationMins !== transition.evidence.durationMins ||
      before.evidence.status !== transition.evidence.status;
    return { transitionId: transition.id, before, after: transition, changed };
  }).filter((impact) => impact.changed);

  const baselineOverlaps = findSequenceOverlaps(baseline.sequence);
  const projectedOverlaps = findSequenceOverlaps(sequence);
  const baselineCounts = countStatuses(baseline.transitions);
  baselineCounts.conflict += baselineOverlaps.length;
  const projectedCounts = countStatuses(after);
  projectedCounts.conflict += projectedOverlaps.length;
  return {
    day: baseline.day, timeZone: baseline.timeZone, proposedChange: { ...change, targetId: changedId },
    baselineStatusCounts: baselineCounts, projectedStatusCounts: projectedCounts,
    impacts,
    overlaps: projectedOverlaps,
    baselineOverlaps,
    sequence: sequence.map(({ id, kind, title, startMinute, durationMins, place, jobContext }) =>
      ({ id, kind, title, startMinute, durationMins, place, jobContext })),
    authority: 'preview_only' as const, persistedRecordsChanged: false as const,
    note: 'Deterministic preview only. No records were written or reordered. Unknown route evidence remains unknown; changing a location or breaking saved itinerary adjacency invalidates affected route evidence.',
  };
}

function countStatuses(transitions: CommitmentTransition[]) {
  return transitions.reduce((counts, transition) => {
    counts[transition.status] += 1;
    return counts;
  }, { clear: 0, tight: 0, conflict: 0, unverifiable: 0 });
}
