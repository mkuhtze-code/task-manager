import type { EnrichedMeaning } from './types';

export type DeterministicCaptureMeaning = {
  title: string;
  items?: string[];
  locationText?: string | null;
  possibleJobId?: string | null;
  listAction?: 'create' | 'append' | 'none';
  titleIsStrong: boolean;
  locationIsStrong: boolean;
  jobIsStrong: boolean;
  listActionIsStrong: boolean;
};

/** Enrichment is proposal-only: deterministic strong fields always win. */
export function mergeEnrichmentProposal(
  deterministic: DeterministicCaptureMeaning,
  proposal: EnrichedMeaning | null,
): DeterministicCaptureMeaning {
  if (!proposal || proposal.confidence < 0.55) return deterministic;
  return {
    ...deterministic,
    title: deterministic.titleIsStrong ? deterministic.title : proposal.title,
    items: deterministic.items?.length ? deterministic.items : proposal.items,
    locationText: deterministic.locationIsStrong ? deterministic.locationText : proposal.locationText ?? deterministic.locationText,
    possibleJobId: deterministic.jobIsStrong ? deterministic.possibleJobId : proposal.possibleJobId ?? deterministic.possibleJobId,
    listAction: deterministic.listActionIsStrong ? deterministic.listAction : proposal.listAction ?? deterministic.listAction,
  };
}
