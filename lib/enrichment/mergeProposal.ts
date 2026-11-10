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


const ITEM_STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'before', 'by', 'for', 'from',
  'in', 'into', 'is', 'it', 'me', 'my', 'of', 'on', 'or', 'our', 'the',
  'then', 'to', 'up', 'with',
]);

function meaningfulTokens(value: string): string[] {
  return value.toLocaleLowerCase().match(/[a-z0-9']{3,}/g)?.filter((token) => !ITEM_STOP_WORDS.has(token)) ?? [];
}

/** Require every proposed item to be lexically anchored in the original capture. */
export function areEnrichedItemsGrounded(items: string[] | undefined, raw: string): items is string[] {
  if (!items || items.length < 2 || items.length > 12) return false;
  const sourceTokens = new Set(meaningfulTokens(raw));
  if (sourceTokens.size < 3) return false;
  const normalizedItems = items.map((item) => item.trim());
  if (normalizedItems.some((item) => !item || item.length > 120)) return false;
  if (new Set(normalizedItems.map((item) => item.toLocaleLowerCase())).size !== normalizedItems.length) return false;
  return normalizedItems.every((item) => {
    const tokens = [...new Set(meaningfulTokens(item))];
    if (tokens.length < 2) return false;
    const overlap = tokens.filter((token) => sourceTokens.has(token)).length;
    return overlap >= Math.max(2, Math.ceil(tokens.length * 0.5));
  });
}

/**
 * Use provider item wording only as a conservative rewrite of deterministic
 * action proposals. It cannot add/remove actions or alter their dates, roles,
 * entity links, or authorization state. Every item must be lexically grounded
 * in the original capture and the item/action counts must agree.
 */
export function applyEnrichedItemSummaries<T extends {
  summary: string;
  blocked?: boolean;
  reason?: string | null;
}>(proposals: T[], items: string[] | undefined, raw: string): T[] {
  if (!items || items.length < 2) return proposals;
  const actionableIndexes = proposals
    .map((proposal, index) => ({ proposal, index }))
    .filter(({ proposal }) =>
      !proposal.blocked &&
      (proposal.reason === 'positive_action' || proposal.reason === 'commitment_signal')
    )
    .map(({ index }) => index);
  if (actionableIndexes.length !== items.length) return proposals;

  if (!areEnrichedItemsGrounded(items, raw)) return proposals;
  const normalizedItems = items.map((item) => item.trim());

  const next = [...proposals];
  actionableIndexes.forEach((proposalIndex, itemIndex) => {
    next[proposalIndex] = { ...next[proposalIndex], summary: normalizedItems[itemIndex] };
  });
  return next;
}
