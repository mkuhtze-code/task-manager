import type { Confidence } from '@/lib/engine';
import type { InteractionResult } from '@/lib/engine/interactionTypes';
import type { UniversalContext } from '../types';
import { activeBehaviorBelief } from '../behavior';
import type { ReconciledOpportunity } from './types';

export type OpportunityDisposition = 'surface' | 'suggest' | 'retain' | 'ignore';

export type OpportunityRankingContext = {
  context: UniversalContext;
  interaction: InteractionResult;
};

export type RankedOpportunity = ReconciledOpportunity & {
  /** Priority is a usefulness estimate, not a probability. */
  score: number;
  /** Evidence-derived confidence estimate, kept separate from priority. */
  confidenceScore: number;
  disposition: OpportunityDisposition;
  reasons: string[];
};

const confidenceWeight: Record<Confidence, number> = {
  low: 15,
  medium: 45,
  high: 75,
};

const kindWeight: Record<ReconciledOpportunity['kind'], number> = {
  spatial: 15,
  temporal: 18,
  job: 20,
  travel: 14,
  meeting: 18,
  dependency: 20,
  information: 10,
  person: 12,
  route: 18,
  memory: 8,
};

function dispositionFor(score: number): OpportunityDisposition {
  if (score >= 85) return 'surface';
  if (score >= 65) return 'suggest';
  if (score >= 45) return 'retain';
  return 'ignore';
}

function behavioralFit(
  ranking: OpportunityRankingContext
): { points: number; reasons: string[] } {
  const action = ranking.interaction.request.action;
  const responseBelief = activeBehaviorBelief(
    ranking.context.beliefs,
    'response.' + action
  );
  if (responseBelief && (responseBelief.confidence === 'medium' || responseBelief.confidence === 'high')) {
    if (responseBelief.value === 'accepted') {
      return { points: 8, reasons: ['you usually accept this kind of suggestion'] };
    }
    if (responseBelief.value === 'rejected') {
      return { points: -12, reasons: ['you usually reject this kind of suggestion'] };
    }
  }

  // Phase 4C: learn whether the work actually fit, not just whether the user
  // accepted the suggestion. Require repeated matching outcomes before changing
  // ranking; a single completion/carry/skipped event is not enough to establish
  // a personal pattern.
  const outcomeBelief = activeBehaviorBelief(
    ranking.context.beliefs,
    'outcome.' + action
  );
  let points = 0;
  const reasons: string[] = [];

  if (
    outcomeBelief &&
    (outcomeBelief.confidence === 'medium' || outcomeBelief.confidence === 'high') &&
    outcomeBelief.supportingEvidence.length >= 2
  ) {
    if (outcomeBelief.value === 'completed') {
      points += 10;
      reasons.push('this kind of work usually fits when suggested');
    }
    if (outcomeBelief.value === 'partial') {
      points += 2;
      reasons.push('this kind of work often only partly fits');
    }
    if (outcomeBelief.value === 'carried') {
      points -= 8;
      reasons.push('this kind of work is often carried forward');
    }
    if (outcomeBelief.value === 'skipped') {
      points -= 12;
      reasons.push('this kind of work is often skipped');
    }
  }

  const primaryVerb = ranking.interaction.request.primaryVerb?.trim().toLowerCase();
  const semanticAction = ranking.interaction.request.action === 'pickup' ? 'pickup' : primaryVerb;
  if (semanticAction) {
    const semanticBelief = activeBehaviorBelief(
      ranking.context.beliefs,
      'outcome.verb.' + semanticAction
    );
    if (
      semanticBelief &&
      (semanticBelief.confidence === 'medium' || semanticBelief.confidence === 'high') &&
      semanticBelief.supportingEvidence.length >= 2
    ) {
      if (semanticBelief.value === 'completed') {
        points += 12;
        reasons.push('you usually complete this kind of action');
      }
      if (semanticBelief.value === 'partial') {
        points += 3;
        reasons.push('you often only partly complete this kind of action');
      }
      if (semanticBelief.value === 'carried') {
        points -= 10;
        reasons.push('you often carry this kind of action forward');
      }
      if (semanticBelief.value === 'skipped') {
        points -= 14;
        reasons.push('you often skip this kind of action');
      }
    }
  }

  return { points, reasons };
}

function requestIsFlexible(interaction: InteractionResult): boolean {
  const text = interaction.request.objectText ?? interaction.message ?? '';
  return /\b(sometime|some time|when you can|if you can|while you.?re there|on the way|on my way|later|this week)\b/i.test(text);
}

function practicalValue(
  opportunity: ReconciledOpportunity,
  ranking: OpportunityRankingContext,
): { points: number; reasons: string[] } {
  const reasons: string[] = [];
  let points = 0;
  const { context, interaction } = ranking;

  if (opportunity.kind === 'spatial' || opportunity.kind === 'route') {
    if (interaction.request.locationText) {
      points += 8;
      reasons.push('same-place context');
    }
    if (requestIsFlexible(interaction)) {
      points += 10;
      reasons.push('flexible timing makes combining practical');
    }
  }

  if (opportunity.kind === 'job') {
    points += 6;
    reasons.push('direct job relevance');
    if (interaction.request.locationText) {
      points += 5;
      reasons.push('requested location is explicit');
    }
  }

  if (opportunity.kind === 'temporal' || opportunity.kind === 'meeting') {
    points += 8;
    reasons.push('timing is directly relevant');
  }

  if (opportunity.kind === 'travel' && context.movement.travel) {
    points += 7;
    reasons.push('active trip context');
  }

  if (opportunity.kind === 'memory') {
    points -= 8;
    reasons.push('memory-only connection is weaker evidence');
  }

  if (context.constraints.remainingMinsToday !== null && context.constraints.remainingMinsToday <= 15) {
    points -= 4;
    reasons.push('today is capacity-constrained');
  }

  return { points, reasons };
}

/**
 * Phase 9 opportunity ranking.
 *
 * Detection answers "is there a connection?".
 * Ranking answers "is it useful enough to bother the user with?".
 *
 * Ranking is deliberately contextual, deterministic and non-mutating.
 * It never changes authority and never executes or reschedules anything.
 */
export function rankOpportunities(
  opportunities: ReconciledOpportunity[],
  ranking: OpportunityRankingContext,
): RankedOpportunity[] {
  return opportunities
    .map((opportunity) => {
      const value = practicalValue(opportunity, ranking);
      const behavior = behavioralFit(ranking);
      const confidenceScore = opportunity.confidenceScore ?? (opportunity.confidence === 'high' ? 0.85 : opportunity.confidence === 'medium' ? 0.68 : 0.48);
      const score = Math.max(
        0,
        Math.min(
          100,
          (opportunity.priorityScore ?? confidenceWeight[opportunity.confidence]) +
            kindWeight[opportunity.kind] +
            value.points +
            behavior.points,
        ),
      );

      return {
        ...opportunity,
        confidenceScore,
        score,
        disposition: dispositionFor(score),
        reasons: [...(opportunity.evidence ?? []), ...value.reasons, ...behavior.reasons],
      };
    })
    .filter((opportunity) => opportunity.disposition !== 'ignore')
    .sort((a, b) => b.score - a.score);
}

export function selectSurfaceOpportunity(
  opportunities: RankedOpportunity[],
  interaction: InteractionResult,
): RankedOpportunity | null {
  const explicitHardSchedule =
    interaction.authority.commitmentClass === 'HARD_COMMITMENT' &&
    (!!interaction.request.timeHint ||
      interaction.request.commitment === 'strong' ||
      interaction.request.flexibility === 'low');
  if (explicitHardSchedule) return null;

  return opportunities.find((opportunity) => opportunity.disposition === 'surface') ?? null;
}
