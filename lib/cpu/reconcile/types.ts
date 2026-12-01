import type { Confidence, EngineAction, EngineRequest, InteractionResult } from '@/lib/engine';
import type { CpuBrainContribution, CpuRelationshipCandidate, CpuObservation } from '../types';
import type { ActReasoningFrame } from './actReasoning';

export type ReconciledConflict = {
  kind: 'action' | 'schedule' | 'relationship' | 'authority' | 'context';
  message: string;
  severity: 'low' | 'medium' | 'high';
  evidence: string[];
};

export type ReconciledOpportunity = {
  kind: 'spatial' | 'temporal' | 'job' | 'travel' | 'meeting' | 'dependency' | 'information' | 'person' | 'route' | 'memory';
  message: string;
  confidence: Confidence;
  /** Evidence-derived confidence estimate; separate from usefulness/priority. */
  confidenceScore?: number;
  /** Contextual usefulness/urgency estimate; never interpreted as confidence. */
  priorityScore?: number;
  /** Semantic act that produced this opportunity, when act-level reasoning is available. */
  actId?: string;
  evidence?: string[];
  entityIds: string[];
  reason: string;
};

export type ReconciledDecision = {
  actReasoning: ActReasoningFrame[];
  rankedOpportunities: import('./opportunityRanker').RankedOpportunity[];
  surfaceOpportunity: import('./opportunityRanker').RankedOpportunity | null;
  primaryIntent: EngineRequest;
  relevantEntities: string[];
  relationships: CpuRelationshipCandidate[];
  opportunities: ReconciledOpportunity[];
  conflicts: ReconciledConflict[];
  recommendedAction: EngineAction | null;
  confidence: Confidence;
  authority: InteractionResult['authority'];
  explanation: string;
  interaction: InteractionResult;
  observations: CpuObservation[];
  evidence: InteractionResult['evidence'];
};

export type ReconciliationInput = {
  interaction: InteractionResult;
  contributions: CpuBrainContribution[];
};
