import type { UniversalContext, CpuBrainContribution } from '../types';
import type { InteractionResult } from '@/lib/engine/interactionTypes';
import { detectConflicts } from './conflicts';
import { detectOpportunities } from './opportunities';
import { rankOpportunities, selectSurfaceOpportunity } from './opportunityRanker';
import { reconcileRelationships } from './relationships';
import { reasonAcrossSemanticActs } from './actReasoning';
import type { ReconciledDecision } from './types';

export function reconcile(
  context: UniversalContext,
  interaction: InteractionResult,
  contributions: CpuBrainContribution[]
): ReconciledDecision {
  const observations = contributions.flatMap((c) => c.observations);
  const relationships = reconcileRelationships(contributions);
  const conflicts = detectConflicts(contributions);
  const actReasoning = reasonAcrossSemanticActs(context.semanticEnvelope, context, interaction);
  // When a valid multi-act envelope exists, it replaces the flattened
  // utterance-level matcher for this cycle. Never mix act-specific evidence
  // with broad request-level matches that could leak one act's entities.
  const opportunities = actReasoning.frames.length
    ? actReasoning.opportunities
    : detectOpportunities(context, interaction);
  const rankedOpportunities = rankOpportunities(opportunities, { context, interaction });
  const surfaceOpportunity = selectSurfaceOpportunity(rankedOpportunities, interaction);

  // Authority has already been decided by the existing engine. Phase 3 must
  // not recalculate or weaken it while the universal dispatcher is not yet in
  // place. In particular, capacity/opportunity signals never veto a user's
  // explicit commitment.
  const authority = interaction.authority;
  const recommendedAction = authority.mayAct ? interaction.action : null;

  // Confidence describes the correctness of the primary interpretation and
  // resulting interaction decision. Specialist observations often report
  // high-confidence context facts (for example, task counts or memory
  // availability); those facts must not inflate confidence in an unrelated
  // or ambiguous user request. Relationship/opportunity confidence remains
  // available on those signals themselves.
  const confidence = interaction.confidence;

  const opportunityText = surfaceOpportunity?.message ?? '';
  const explanation = opportunityText
    ? [interaction.explanation, opportunityText].filter(Boolean).join(' ').trim()
    : interaction.explanation;

  return {
    primaryIntent: interaction.request,
    relevantEntities: relationships.flatMap((r) => [r.sourceId, r.targetId]),
    relationships,
    opportunities,
    actReasoning: actReasoning.frames,
    rankedOpportunities,
    surfaceOpportunity,
    conflicts,
    recommendedAction,
    confidence,
    authority,
    explanation,
    interaction,
    observations,
    evidence: interaction.evidence,
  };
}
