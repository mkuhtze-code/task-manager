/**
 * Link a conditional proposal to the act it names in the same dump.
 *
 * The link is propose-time evidence only. It never authorizes a write and it
 * never invents a target: when the condition names no earlier act, the
 * proposal stays unlinked, exactly as before.
 */
import type { CaptureProposalItem } from './proposal';

const STOP_WORDS = new Set([
  'about', 'after', 'again', 'also', 'and', 'are', 'because', 'been', 'before',
  'being', 'both', 'but', 'can', 'could', 'does', 'done', 'either', 'for',
  'from', 'get', 'gets', 'had', 'has', 'have', 'her', 'here', 'him', 'his',
  'how', 'into', 'its', 'just', 'like', 'make', 'may', 'more', 'most', 'must',
  'need', 'needs', 'not', 'now', 'off', 'once', 'only', 'other', 'our', 'out',
  'over', 'own', 'same', 'she', 'should', 'some', 'such', 'than', 'that',
  'the', 'their', 'them', 'then', 'there', 'these', 'they', 'this', 'those',
  'through', 'too', 'under', 'until', 'very', 'was', 'were', 'what', 'when',
  'where', 'which', 'while', 'who', 'will', 'with', 'would', 'you', 'your',
  // Condition vocabulary: it describes the gate, not the act it names.
  'happy', 'proceed', 'approve', 'approved', 'approves', 'agree', 'agrees',
  'accept', 'accepts', 'confirm', 'confirms', 'confirmed', 'okay', 'fine',
  'able', 'ready', 'comes', 'back', 'goes', 'ahead', 'says', 'said', 'wants',
  'want',
]);

/** Words that stand in for an earlier act instead of naming a new one. */
const ANAPHOR_RE =
  /\b(?:they|them|their|theirs|he|him|his|she|her|hers|it|its|this|that|these|those)\b/i;

function contentTokens(value: string): string[] {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 4 && !STOP_WORDS.has(token));
}

export type DependencyLinkEvidence = {
  dependsOnProposalId: string;
  /** Why this target was chosen: shared wording, or a referring pronoun. */
  via: 'shared_reference' | 'anaphor';
  triggerCondition: string;
};

function withLink(
  proposal: CaptureProposalItem,
  target: CaptureProposalItem,
  via: DependencyLinkEvidence['via'],
  triggerCondition: string,
): CaptureProposalItem {
  const evidence: DependencyLinkEvidence = {
    dependsOnProposalId: target.proposalId,
    via,
    triggerCondition,
  };
  return {
    ...proposal,
    dependsOnProposalId: target.proposalId,
    legacyFields: {
      ...(proposal.legacyFields ?? {}),
      dependencyLink: evidence,
    },
  };
}

/**
 * Resolve each conditional proposal against the acts before it in this dump.
 *
 * Rules, in order:
 * 1. An explicit link already present is kept.
 * 2. Shared content wording with exactly one earlier act names that act.
 * 3. A condition that refers with a pronoun names the nearest earlier act.
 * 4. Otherwise the proposal stays unlinked.
 */
export function linkConditionalProposals(
  proposals: CaptureProposalItem[],
): CaptureProposalItem[] {
  if (proposals.length < 2) return proposals;

  return proposals.map((proposal, index) => {
    if (proposal.blocked) return proposal;
    if (proposal.timeRole !== 'conditional') return proposal;
    if (proposal.dependsOnProposalId) return proposal;

    const triggerCondition = proposal.triggerCondition?.trim();
    if (!triggerCondition) return proposal;

    const candidates = proposals
      .slice(0, index)
      .filter((candidate) => !candidate.blocked && candidate.operation !== 'link');
    if (candidates.length === 0) return proposal;

    const triggerTokens = new Set(contentTokens(triggerCondition));
    let best: CaptureProposalItem | null = null;
    let bestScore = 0;
    let bestIsTied = false;

    for (const candidate of candidates) {
      const candidateTokens = new Set(
        contentTokens(`${candidate.summary} ${candidate.sourceText ?? ''}`),
      );
      let score = 0;
      for (const token of triggerTokens) {
        if (candidateTokens.has(token)) score += 1;
      }
      if (score > bestScore) {
        best = candidate;
        bestScore = score;
        bestIsTied = false;
      } else if (score === bestScore && score > 0) {
        bestIsTied = true;
      }
    }

    if (best && bestScore > 0 && !bestIsTied) {
      return withLink(proposal, best, 'shared_reference', triggerCondition);
    }
    if (ANAPHOR_RE.test(triggerCondition)) {
      // A referring pronoun points at real work, not at another gated act.
      // Two follow-ups on the same outcome both name the first act.
      const unconditional = candidates.filter(
        (candidate) => candidate.timeRole !== 'conditional',
      );
      const pool = unconditional.length > 0 ? unconditional : candidates;
      return withLink(proposal, pool[pool.length - 1], 'anaphor', triggerCondition);
    }
    return proposal;
  });
}
