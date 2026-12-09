// lib/thinking/v3/index.ts
// Public surface — Phase 1–9 decision traces.

export type {
  Confidence,
  Authority,
  ModelMaturity,
  LearningPhase,
  OutcomeKind,
  DecisionKind,
  FitState,
  EvidenceKind,
  StalenessStatus,
  ContradictionStatus,
  DurationDistribution,
  ConfidenceProfile,
  TaskFact,
  ContextSnapshot,
  Evidence,
  Belief,
  Prediction,
  Outcome,
  Decision,
  DecisionTrace,
  ModelState,
} from './types';

export {
  MODEL_VERSION,
  ALGORITHM_VERSION,
  FEATURE_VERSION,
} from './types';

export {
  confidenceProfileFromV1,
  emptyContextSnapshot,
  taskFactFromCompleted,
  taskFactFromHistorical,
  predictionFromLogEntry,
  outcomeFromCompletion,
  pointDistribution,
  minimalEvidence,
  currentVersions,
  durationBeliefFromSamples,
} from './adapters';

export type { ThinkingEventKind, ThinkingEvent } from './events';
export { makeEventId, makeDecisionId, buildThinkingEvent } from './events';

export {
  mean,
  median,
  trimmedMean,
  weightedAverage,
  recencyWeights,
  recencyWeightedMean,
  recencyWeightedMedian,
  standardDeviation,
  mad,
  madScaled,
  percentile,
  iqr,
  weightedPercentile,
  shrinkTowardPrior,
  blendEstimates,
  robustInterval,
  durationFromSamples,
  consistencyScore,
  effectMagnitudeFromRatio,
} from './stats';
export type { RobustSpread } from './stats';

export type { HistorySample, ClusterModel } from './clusters';
export {
  CLUSTER_MATCH_THRESHOLD,
  CLUSTER_VERSION,
  GENERIC_TOKENS,
  JOIN_THRESHOLD,
  tokenize,
  tokenSet,
  tokenWeight,
  discriminativeTokens,
  jaccard,
  weightedJaccard,
  clusterIdFromTokens,
  buildClusterModels,
  matchCluster,
  userDurationFromClusters,
  personalMedianMins,
} from './clusters';

export type {
  PersonalModelPriors,
  ClosedOutcomeSample,
  PersonalModel,
  HierarchicalDuration,
  SameDayLookup,
} from './model';
export {
  SYSTEM_DEFAULT_MINS,
  DEFAULT_PRIOR_STRENGTH,
  buildPersonalModel,
  lookupHierarchicalDuration,
  lookupSameDayRate,
  learningPhaseFromClosedCount,
  maturityFromEvidence,
  historySampleFromRow,
  modelVersions,
} from './model';

export type {
  DayPeriod,
  DurationContext,
  ContextDurationLevel,
  ContextualDuration,
} from './contextDuration';
export {
  MIN_CONTEXT_SAMPLES,
  placeKey,
  classifyDayPeriod,
  filterSamplesForContext,
  lookupContextualDuration,
} from './contextDuration';

export type { V3EstimateSuggestion, SuggestHistoryRow, SuggestEstimateOpts } from './suggest';
export {
  MIN_SAMPLES_FOR_SUGGESTION as V3_MIN_SAMPLES_FOR_SUGGESTION,
  suggestEstimateV3,
  personalModelFromHistory,
} from './suggest';

export type { UserCalendarContext } from './temporal';
export {
  localDateString,
  localHour,
  localDayOfWeek,
  sameLocalCalendarDay,
  completionAgeDays,
  taskAgeDaysAt,
  periodFromLocalHour,
  buildUserCalendarContext,
} from './temporal';

export type {
  WorkEpisode,
  EpisodeOutcome,
  DurationEvidenceKind,
  EpisodeBuildInput,
} from './episodes';
export {
  buildWorkEpisode,
  trainMinutesFromEpisode,
  safeActualForCalibration,
  episodeSignalsFromTask,
} from './episodes';

export type {
  TaskIdentityRef,
  TaskFeatures,
  SequenceEdge,
} from './identity';
export {
  sameTaskIdentity,
  distinctDespiteSameText,
  sequenceEdge,
  taskKeyedMap,
  assertTaskId,
} from './identity';

export type { EvidenceQuality, EvidenceQualityInput } from './evidenceQuality';
export {
  independentFromEpisodes,
  contradictionFromSamples,
  stalenessFromDate,
  STALE_AFTER_DAYS,
  assessEvidenceQuality,
  propagateConfidence,
  confidenceProfileFromQuality,
} from './evidenceQuality';

export type { DurationMode, MultimodalDuration } from './durationModes';
export {
  detectDurationModes,
  multimodalDurationFromSamples,
} from './durationModes';

export type { CalibrationPair, CalibrationReport } from './calibrationMetrics';
export { logRatio, calibrateFromPairs } from './calibrationMetrics';

export type {
  BehaviourSample,
  ClusterBehaviourSlice,
  UserBehaviourModel,
} from './behaviour';
export {
  buildUserBehaviourModel,
  lookupClusterBehaviour,
  behaviourSamplesFromHistory,
} from './behaviour';

export type { FitInput, FitDecision, FitCalendarContext } from './fit';
export { decideTaskFit } from './fit';

export type { SequenceItem, SequencePlan, SequenceUrgency } from './sequence';
export {
  minsToNextCommitment,
  meetingDensityInWindow,
  orderSequenceItems,
  planCapacitySequence,
  sequenceItemFromProfile,
} from './sequence';

export type { TraceFitOpts, TraceSequenceOpts } from './decisionTrace';
export {
  decisionFromFit,
  traceFromFit,
  recordFitDecision,
  decisionFromSequence,
  traceFromSequence,
  recordSequenceDecision,
  decisionFromDuration,
} from './decisionTrace';

export type { BeliefAuthority } from './learningRates';
export {
  priorStrengthForCleanN,
  authorityFromCleanN,
  CONTEXT_LEAF_AUTHORITY_MIN,
} from './learningRates';

export type {
  MultiChannelBelief,
  MultiChannelModel,
  BeliefBuildSample,
} from './beliefs';
export {
  buildMultiChannelModel,
  lookupMultiChannelBelief,
  beliefSamplesFromHistory,
} from './beliefs';

export type {
  PlacementOutcomeKind,
  PlacementOutcomeRow,
  PlacementOutcomeCounts,
  PlacementOutcomeSummary,
} from './placementOutcomes';
export {
  normalizePlacementOutcome,
  isCleanDurationOutcome,
  summarizePlacementOutcomes,
  placementOutcomeRowsFromLog,
} from './placementOutcomes';

export type { TimedDurationSample, RegimeDetection } from './regime';
export {
  detectRegimeShift,
  regimeAwareExpectedMins,
  timedSamplesFromHistory,
  REGIME_MIN_WINDOW,
  REGIME_RECENT_K,
  REGIME_LOG_THRESHOLD,
  REGIME_PRE_SHIFT_WEIGHT,
} from './regime';

export type {
  TimedCalibrationPair,
  HorizonDays,
  HorizonCalibration,
  CalibrationProgression,
} from './calibrationHarness';
export {
  pairsInHorizon,
  calibrationAtHorizon,
  calibrationProgression,
  fitRegretRate,
} from './calibrationHarness';

export type {
  StructuralShapeClass,
  WorkKeyParts,
  WorkKeyResult,
  WorkIdentityInput,
  WorkLeafSample,
  WorkLeaf,
} from './workIdentity';
export {
  WORK_KEY_VERSION,
  AMBIGUOUS_ONLY_TOKENS,
  structuralShapeClass,
  placeKeyFromText,
  lexicalFingerprint,
  computeWorkKey,
  workIdentitiesCompatible,
  resolveWorkKeyToLeaf,
  buildWorkLeaves,
  matchWorkLeaf,
  workKeyFromHistoryRow,
} from './workIdentity';

export type {
  TrainingChannelTag,
  TripleCalibrationPair,
  HorizonTriple,
  TripleCalibrationProgression,
} from './tripleCalibration';
export {
  OVERRIDE_RELATIVE_EPSILON,
  isCleanDoneChannel,
  isOverride,
  modelPairsFromTriple,
  intentPairsFromTriple,
  overrideRateFromPairs,
  tripleAtHorizon,
  tripleCalibrationProgression,
  intentResidualBias,
  modelOnlyProgressionFromLegacy,
} from './tripleCalibration';

export type { RegimePhase, RegimeLeafState, RegimeExpected } from './regimeLeaf';
export {
  CUSUM_THRESHOLD,
  CUSUM_MIN_RECENT,
  DAY_WINDOW_DAYS,
  POST_SHIFT_CONFIRM,
  detectCusumShift,
  detectDayWindowShift,
  computeRegimeLeafState,
  expectedMinsForRegimeState,
  regimeStateFromWorkLeaf,
} from './regimeLeaf';

export type {
  PredictionLifecycleStatus,
  LifecycleOutcomeKind,
  OpenPredictionRow,
  ResolvePolicy,
} from './predictionLifecycle';
export {
  PREDICTION_OPEN_HORIZON_DAYS,
  DEFAULT_RESOLVE_POLICY,
  isCleanOutcome,
  isDirtyOutcome,
  statusAfterOutcome,
  mayTrainDurationFromLifecycle,
  isOpenRow,
  shouldExpireOpen,
  expireOpenPredictions,
  selectOpenPredictionForTaskId,
  assertResolveIdentity,
  supersedeOpenForTask,
  estimateOnlyRate,
} from './predictionLifecycle';
