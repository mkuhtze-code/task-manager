/**
 * Dokkit CPU — universal orchestration contracts.
 *
 * Phase 1 is intentionally additive. Existing domain engines remain the
 * source of truth; the CPU provides the common language between them.
 *
 * No LLM. No new domain logic. No mutation is performed by these contracts.
 */

import type {
  Confidence,
  EngineAction,
  EngineRequest,
  LearningEvidence,
  ReasoningContext,
  WorkingMemorySnapshot,
} from '@/lib/engine';
import type {
  InteractionInput,
  InteractionResult,
} from '@/lib/engine/interactionTypes';
import type { ReconciledConflict, ReconciledOpportunity } from './reconcile/types';
import type { BeliefGraph } from './beliefs';
import type { BehaviorObservation } from './behavior';
import type { ContextReferenceResolution } from './referenceResolver';
import type { SemanticEnvelope } from '@/lib/semantic-contract/envelope';
import type { ActReasoningFrame } from './reconcile/actReasoning';
import type { UniversalContextEvidence, UniversalContextSnapshot } from './context/contract';
import type { OperationalReasoning } from '@/lib/intelligence/operationalReasoning';
import type { HistoricalTask } from '@/lib/taskIntelligence';
import type { RuntimeObservations } from '@/lib/thinking/runtimeObservations';

export type CpuBrainId =
  | 'semantics'
  | 'speech'
  | 'tasks'
  | 'jobs'
  | 'meetings'
  | 'travel'
  | 'calendar'
  | 'location'
  | 'memory'
  | 'thinking'
  | 'learning'
  | 'authority';

export type CpuInterface =
  | 'capture'
  | 'today'
  | 'jobs'
  | 'meetings'
  | 'travel'
  | 'voice'
  | 'android'
  | 'android_auto'
  | 'unknown';

/**
 * Real V3 day inputs, supplied by the surface that owns the day model.
 *
 * The CPU does not fetch history or read a user's settings. When a surface has
 * them, it passes them here so the shared reasoning pipeline can run Thinking
 * V3 instead of reporting it as unavailable.
 */
export type CpuDayModelInput = {
  /** Instant of this cycle. Defaults to the interaction context clock. */
  now?: string | Date | null;
  /** IANA zone of the workspace day. Defaults to the snapshot zone. */
  timeZone?: string | null;
  remainingWindowMins?: number | null;
  workEndMins?: number | null;
  history?: HistoricalTask[] | null;
  runtime?: RuntimeObservations | null;
};

export type CpuInput = InteractionInput & {
  /** Multi-act semantic evidence from Capture; advisory and non-authoritative. */
  semanticEnvelope?: SemanticEnvelope;
  /** Real day-model inputs so the Tasks brain can run Thinking V3. */
  dayModel?: CpuDayModelInput;
  /** Real user behaviour observed after or around an interaction. */
  behavior?: BehaviorObservation[];
  /** Authenticated, bounded workspace snapshot supplied by a surface/service. */
  contextSnapshot?: UniversalContextSnapshot;
  /**
   * Optional CPU metadata. Existing InteractionInput remains the canonical
   * input contract and is never mutated.
   */
  cpu?: {
    interface?: CpuInterface;
    requestId?: string | null;
    correlationId?: string | null;
  };
};

export type ContextEntity = {
  id: string;
  kind: 'task' | 'job' | 'meeting' | 'list' | 'trip' | 'location' | 'person' | 'request' | 'unknown';
  label: string;
  metadata?: Record<string, string | number | boolean | null>;
};

export type SituationModel = {
  /** Canonical snapshot of the user's current situation for this CPU cycle. */
  version: 1;
  nowIso: string;
  userId: string | null;
  interface: CpuInterface;
  surface: string | null;
  activity: string | null;
  focus: InteractionInput['context']['currentFocus'] | null;
  request: EngineRequest;
  authority: InteractionResult['authority'];
  work: UniversalContext['work'];
  commitments: UniversalContext['commitments'];
  movement: UniversalContext['movement'];
  memory: UniversalContext['memory'];
  constraints: UniversalContext['constraints'];
  confidence: Confidence;
  beliefs: BeliefGraph;
  references: ContextReferenceResolution;
};

export type UniversalContext = {
  /** Bounded, provenance-bearing workspace reality shared across all brains. */
  snapshot: UniversalContextSnapshot;
  /** Context evidence is separate from beliefs and never grants authority. */
  evidence: UniversalContextEvidence[];
  /** Canonical cognitive state. Specialist brains should prefer this over parallel slices. */
  situation: SituationModel;
  /** Exact semantic evidence shared with act-level CPU reasoning. */
  semanticEnvelope?: SemanticEnvelope;
  beliefs: BeliefGraph;
  references: ContextReferenceResolution;
  nowIso: string;
  interface: CpuInterface;
  activity: string | null;
  surface: string | null;
  currentFocus: InteractionInput['context']['currentFocus'] | null;

  user: { id: string | null };

  current: {
    interface: CpuInterface;
    surface: string | null;
    activity: string | null;
    focus: InteractionInput['context']['currentFocus'] | null;
  };

  work: {
    today: {
      date: string | null;
      remainingMins: number | null;
      openTaskCount: number;
    };
    tasks: { knownCount: number | null };
    jobs: { items: InteractionInput['context']['jobs'] };
  };

  commitments: {
    calendar: {
      available: boolean;
      commitments: InteractionInput['context']['meetings'];
    };
    meetings: { items: InteractionInput['context']['meetings'] };
  };

  movement: {
    location: {
      currentText: string | null;
      knownLocations: string[];
    };
    travel: ReasoningContext['travel'];
    route: { available: boolean };
  };

  collections: { lists: ContextEntity[] };

  memory: {
    working: WorkingMemorySnapshot;
    learned: ContextEntity[];
  };

  relationships: ContextEntity[];

  constraints: {
    remainingMinsToday: number | null;
    hasActiveTravel: boolean;
  };

  reasoning: ReasoningContext;
  interaction: InteractionInput['context'];
};

export type CpuObservation = {
  brain: CpuBrainId;
  kind:
    | 'fact'
    | 'constraint'
    | 'relationship'
    | 'suggestion'
    | 'conflict'
    | 'decision'
    | 'no_signal';
  value: string;
  confidence: Confidence;
  evidence?: string[];
  entityIds?: string[];
};

export type CpuRelationshipCandidate = {
  sourceId: string;
  targetId: string;
  relation:
    | 'related_to'
    | 'belongs_to'
    | 'located_at'
    | 'scheduled_for'
    | 'depends_on'
    | 'associated_with'
    | 'nearby'
    | 'possible_duplicate';
  confidence: Confidence;
  reason: string;
};

export type CpuBrainContribution = {
  brain: CpuBrainId;
  observations: CpuObservation[];
  relationships: CpuRelationshipCandidate[];
  evidence: LearningEvidence[];
  /** The shared read-only reasoning result, when a brain produced one. */
  reasoning?: OperationalReasoning;
};

export type CpuDecision = {
  /** The legacy interaction result remains authoritative in Phase 1. */
  outcome: InteractionResult['outcome'];
  message: string;
  action: EngineAction | null;
  request: EngineRequest;
  confidence: Confidence;
  observations: CpuObservation[];
  actReasoning: ActReasoningFrame[];
  relationships: CpuRelationshipCandidate[];
  opportunities: ReconciledOpportunity[];
  rankedOpportunities: import('./reconcile/opportunityRanker').RankedOpportunity[];
  surfaceOpportunity: import('./reconcile/opportunityRanker').RankedOpportunity | null;
  conflicts: ReconciledConflict[];
  recommendedAction: EngineAction | null;
  authority: InteractionResult['authority'];
  explanation: string;
  evidence: LearningEvidence[];
  /** Existing result retained so callers can migrate incrementally. */
  interaction: InteractionResult;
};

export type CpuCycleResult = {
  context: UniversalContext;
  contributions: CpuBrainContribution[];
  decision: CpuDecision;
  /**
   * The same reasoning object every other surface reads. Exposed so callers and
   * tests can compare it without parsing observation strings.
   */
  operationalReasoning: OperationalReasoning | null;
};

export type CpuBrain = {
  id: CpuBrainId;
  /**
   * Phase 1 brains are adapters around existing intelligence. Future phases
   * can replace individual adapters without changing the CPU contract.
   */
  contribute(
    input: CpuInput,
    context: UniversalContext,
    interaction: InteractionResult
  ): CpuBrainContribution;
};
