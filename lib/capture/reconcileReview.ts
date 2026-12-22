/**
 * Capture review reads the same reconciled day understanding as Today and
 * the day-read endpoint. It does not add another planner or writer.
 */
import type { CaptureProposalItem } from './proposal';
import type { UniversalContextSnapshot } from '@/lib/cpu/context/contract';
import { buildOperationalReasoning, toWallClockDate, type OperationalReasoning } from '@/lib/intelligence/operationalReasoning';

export type ReconciledCaptureReview = {
  proposals: CaptureProposalItem[];
  reasoning: OperationalReasoning | null;
};

export function reconcileCaptureReview(input: {
  proposals: CaptureProposalItem[];
  snapshot?: UniversalContextSnapshot | null;
  day: string;
  now?: Date;
}): ReconciledCaptureReview {
  const snapshot = input.snapshot;
  if (!snapshot) return { proposals: input.proposals, reasoning: null };
  const timeZone = snapshot.timeZone;
  if (!timeZone) return { proposals: input.proposals, reasoning: null };
  const reasoning = buildOperationalReasoning({
    snapshot,
    day: input.day,
    timeZone,
    now: toWallClockDate(input.now ?? new Date(), timeZone),
  });

  const conflictNote = reasoning.consensus.conflictCount > 0
    ? `Today shows ${reasoning.consensus.conflictCount} fixed-commitment conflict(s) on this day. Check before adding.`
    : null;

  let noteAttached = false;
  const proposals = input.proposals.map((proposal) => {
    const addNote = conflictNote && !noteAttached && (proposal.actKind === 'meeting' || proposal.intendedTime);
    if (addNote) noteAttached = true;
    return {
      ...proposal,
      ...(addNote
        ? { info: proposal.info ? `${proposal.info} ${conflictNote}` : conflictNote }
        : {}),
      legacyFields: {
        ...(proposal.legacyFields ?? {}),
        reconciledReview: {
          day: reasoning.day,
          timeZone: reasoning.timeZone,
          status: reasoning.consensus.status,
          conflictCount: reasoning.consensus.conflictCount,
          overflowCount: reasoning.consensus.overflowCount,
          coverage: reasoning.consensus.coverage,
          operationalStatus: reasoning.v3Day.status,
        },
      },
    };
  });
  return { proposals, reasoning };
}
