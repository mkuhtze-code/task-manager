/**
 * Runtime observations — one shared slice of history for daily decisions.
 *
 * Capture (duration chip), capacity (dayFit), and Jobs remaining should all
 * read the same match: duration, same-day behaviour, place, and label.
 *
 * Phase 6–7: UserBehaviourModel + PersonalModel (hierarchical duration)
 * built once per history load — not per-task.
 *
 * Pure and deterministic. Never invents jobs or places.
 */

import {
  buildClusters,
  suggestEstimate,
  type HistoricalTask,
  type TaskCluster,
  type EstimateSuggestion,
  type ClusterLocation,
} from '@/lib/taskIntelligence';
import { isReliableActualMins } from '@/lib/thinking/durationQuality';
import {
  buildUserBehaviourModel,
  behaviourSamplesFromHistory,
  lookupClusterBehaviour,
  type UserBehaviourModel,
  type ClusterBehaviourSlice,
} from '@/lib/thinking/v3/behaviour';
import {
  buildMultiChannelModel,
  beliefSamplesFromHistory,
  lookupMultiChannelBelief,
  type MultiChannelModel,
  type MultiChannelBelief,
} from '@/lib/thinking/v3/beliefs';
import {
  buildPersonalModel,
  lookupHierarchicalDuration,
  historySampleFromRow,
  type PersonalModel,
  type HierarchicalDuration,
} from '@/lib/thinking/v3/model';
import {
  buildWorkLeaves,
  matchWorkLeaf,
  type WorkLeaf,
} from '@/lib/thinking/v3/workIdentity';
import { durationFromSamples } from '@/lib/thinking/v3/stats';
import { buildClusterModels } from '@/lib/thinking/v3/clusters';
import {
  detectRegimeShift,
  regimeAwareExpectedMins,
  type RegimeDetection,
} from '@/lib/thinking/v3/regime';
import {
  assessEvidenceQuality,
  confidenceProfileFromQuality,
  contradictionFromSamples,
  propagateConfidence,
  stalenessFromDate,
} from '@/lib/thinking/v3/evidenceQuality';
import { priorStrengthForCleanN, authorityFromCleanN } from '@/lib/thinking/v3/learningRates';
import { shrinkTowardPrior } from '@/lib/thinking/v3/stats';
import { sameCalendarDay } from '@/lib/calendarDay';
import {
  matchDurationRule,
  type DurationRule,
} from '@/lib/patterns/generatePatterns';

const MATCH_THRESHOLD = 0.4;
const MIN_BEHAVIOUR_SAMPLES = 2;
/** Cap history fed into behaviour + clusters for runtime cost. */
const RUNTIME_HISTORY_CAP = 300;

export type ClusterBehaviour = {
  sameDayRate: number;
  samples: number;
};

export type RuntimeObservations = {
  history: HistoricalTask[];
  clusters: TaskCluster[];
  personalMedian: number | null;
  behaviourByLabel: Record<string, ClusterBehaviour>;
  softFloorMins: number;
  /** Scales lean on learned duration (from calibration). */
  blendScale: number;
  calibrationExplain: string | null;
  anchorSameDayRate: number;
  flexibleSameDayRate: number;
  /** Phase 6 — estimation bias, carry patterns, variance. */
  behaviour: UserBehaviourModel | null;
  /** Phase 7 — hierarchical duration model (built once). */
  personalModel: PersonalModel | null;
  /** FP-1 — carry / fragility per kind of work (built once). */
  multiChannel: MultiChannelModel | null;
  /** S1 — work identity leaves (job/place/fingerprint aggregation). */
  workLeaves: WorkLeaf[];
  /** Clock the caller measured with, or null when it did not supply one. */
  asOf: string | null;
  /** IANA time zone the caller reasoned in, or null when it did not say. */
  timeZone: string | null;
  /** Standing duration rules the owner confirmed on Patterns. */
  durationRules: DurationRule[];
};

export type TaskSignals = {
  estimate: EstimateSuggestion | null;
  sameDayRate: number | null;
  sameDaySamples: number;
  sameDayEvidenceSource: 'context' | 'text' | 'none';
  location: ClusterLocation | null;
  matchedLabel: string | null;
  explainDuration: string | null;
  explainBehaviour: string | null;
  /** Phase 6 cluster behaviour slice when matched. */
  clusterBehaviour: ClusterBehaviourSlice | null;
  /** Soft capacity scale from estimation bias (1 = neutral). */
  capacityBiasScale: number;
  /** Phase 7 hierarchical duration belief. */
  hierarchicalDuration: HierarchicalDuration | null;
  /** FP-3 duration change point for the matched work, when one was found. */
  regime: RegimeDetection | null;
  /** FP-1 matched belief: carry hazard and fragility for this kind of work. */
  multiChannel: MultiChannelBelief | null;
  /** S1 matched work identity leaf. */
  workLeaf: WorkLeaf | null;
  workKey: string | null;
  preferredDayPart: 'morning' | 'midday' | 'afternoon' | 'evening' | null;
  dayPartSamples: number;
};

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 1)
  );
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

function findBestCluster(
  inputTokens: Set<string>,
  clusters: TaskCluster[]
): { cluster: TaskCluster; score: number } | null {
  let best: TaskCluster | null = null;
  let bestScore = 0;
  for (const c of clusters) {
    const score = jaccard(inputTokens, c.tokens);
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  if (!best || bestScore < MATCH_THRESHOLD) return null;
  return { cluster: best, score: bestScore };
}

function personalMedianActual(history: HistoricalTask[]): number | null {
  const vals = history
    .map((h) => h.actual_mins)
    .filter((m): m is number => isReliableActualMins(m))
    .sort((a, b) => a - b);
  if (vals.length === 0) return null;
  const mid = Math.floor(vals.length / 2);
  return vals.length % 2 === 0
    ? Math.round((vals[mid - 1] + vals[mid]) / 2)
    : vals[mid];
}

/**
 * Dampened capacity scale from log-bias.
 * Positive bias (actual > estimate) → scale > 1 so the day plans more honestly.
 */
export function capacityBiasScaleFromBehaviour(
  behaviour: UserBehaviourModel | null,
  text: string
): number {
  if (!behaviour || behaviour.calibrationSampleCount < 3) return 1;
  const slice = lookupClusterBehaviour(text, behaviour);
  const logBias =
    slice?.estimationLogBias ?? behaviour.estimationLogBias;
  if (logBias == null || !Number.isFinite(logBias)) return 1;
  const scale = Math.exp(logBias * 0.5);
  return Math.min(1.45, Math.max(0.75, scale));
}

export type RuntimeObservationsOptions = {
  softFloorMins?: number;
  blendScale?: number;
  calibrationExplain?: string | null;
  anchorSameDayRate?: number;
  flexibleSameDayRate?: number;
  userId?: string;
  updatedAt?: string;
  timezone?: string;
  durationRules?: DurationRule[];
};

const runtimeCache = new WeakMap<HistoricalTask[], Map<string, RuntimeObservations>>();
const MAX_RUNTIME_CACHE_KEYS = 8;

function runtimeOptionsKey(options?: RuntimeObservationsOptions): string {
  return JSON.stringify([
    options?.softFloorMins ?? null,
    options?.blendScale ?? null,
    options?.calibrationExplain ?? null,
    options?.anchorSameDayRate ?? null,
    options?.flexibleSameDayRate ?? null,
    options?.userId ?? null,
    options?.updatedAt ?? null,
    options?.timezone ?? null,
    (options?.durationRules ?? []).map((rule) => [
      rule.id,
      rule.label,
      rule.tokens,
      rule.mins,
    ]),
  ]);
}

/**
 * History arrays are treated as immutable. Repeated reads in one render reuse
 * the same built model; a new array or a changed option gets a fresh build.
 */
export function buildRuntimeObservations(
  history: HistoricalTask[],
  options?: RuntimeObservationsOptions,
): RuntimeObservations {
  const key = runtimeOptionsKey(options);
  let byKey = runtimeCache.get(history);
  if (!byKey) {
    byKey = new Map();
    runtimeCache.set(history, byKey);
  }
  const cached = byKey.get(key);
  if (cached) return cached;

  const result = computeRuntimeObservations(history, options);
  if (byKey.size >= MAX_RUNTIME_CACHE_KEYS) {
    const oldest = byKey.keys().next().value;
    if (oldest !== undefined) byKey.delete(oldest);
  }
  byKey.set(key, result);
  return result;
}

function computeRuntimeObservations(
  history: HistoricalTask[],
  options?: RuntimeObservationsOptions,
): RuntimeObservations {
  // Normalize ordering before applying the runtime cap. Callers usually
  // fetch newest-first, but tests and other consumers may supply any order.
  const newestFirst = [...history].sort((a, b) => {
    const aTime = Date.parse(a.completed_at ?? a.created_at ?? '') || 0;
    const bTime = Date.parse(b.completed_at ?? b.created_at ?? '') || 0;
    return bTime - aTime;
  });
  const capped = newestFirst.slice(0, RUNTIME_HISTORY_CAP);
  const timeZone = options?.timezone ?? null;

  const clusters = buildClusters(capped, { timeZone });
  const behaviourByLabel: Record<string, ClusterBehaviour> = {};

  const cappedTokenSets = capped.map((h) => new Set(tokenize(h.text)));
  for (const cluster of clusters) {
    let matched = 0;
    let sameDay = 0;
    for (let index = 0; index < capped.length; index += 1) {
      const h = capped[index];
      const score = jaccard(cluster.tokens, cappedTokenSets[index]);
      if (score < MATCH_THRESHOLD) continue;
      if (!(h.created_at && h.completed_at)) continue;
      matched++;
      if (sameCalendarDay(h.created_at, h.completed_at, timeZone)) sameDay++;
    }
    if (matched >= MIN_BEHAVIOUR_SAMPLES) {
      behaviourByLabel[cluster.label] = {
        sameDayRate: sameDay / matched,
        samples: matched,
      };
    }
  }

  const updatedAt = options?.updatedAt ?? '1970-01-01T00:00:00.000Z';
  const userId = options?.userId ?? 'runtime';

  // Behaviour, personal and multi-channel models all cluster the same history.
  // Build the cluster models once and share them instead of rebuilding three
  // times on the first Today render.
  const personalSamples = capped.length >= 1
    ? capped.map((h) =>
        historySampleFromRow({
          text: h.text,
          actual_mins: h.actual_mins,
          created_at: h.created_at,
          completed_at: h.completed_at,
          job_id: h.job_id,
          location_text: h.location_text,
        })
      )
    : [];
  const sharedClusters = personalSamples.length > 0 ? buildClusterModels(personalSamples) : [];

  let behaviour: UserBehaviourModel | null = null;
  if (capped.length >= 2) {
    const samples = behaviourSamplesFromHistory(
      capped.map((h) => ({
        text: h.text,
        actual_mins: h.actual_mins,
        estimate_mins: h.estimate_mins,
        created_at: h.created_at,
        completed_at: h.completed_at,
        job_id: h.job_id,
      }))
    );
    behaviour = buildUserBehaviourModel({
      userId,
      samples,
      updatedAt,
      timezone: timeZone ?? undefined,
      precomputedClusters: sharedClusters,
    });
  }

  let personalModel: PersonalModel | null = null;
  if (capped.length >= 1) {
    personalModel = buildPersonalModel({
      userId,
      samples: personalSamples,
      priors: {
        softFloorMins: options?.softFloorMins ?? 30,
        anchorSameDayRate: options?.anchorSameDayRate ?? 0.55,
        flexibleSameDayRate: options?.flexibleSameDayRate ?? 0.4,
        blendScale: options?.blendScale ?? 1,
      },
      updatedAt,
      precomputedClusters: sharedClusters,
    });
  }

  // FP-1 — carry hazard and fragility per kind of work, from the same history.
  // Two samples of a kind are the floor: below that a hazard is a coin toss.
  let multiChannel: MultiChannelModel | null = null;
  if (capped.length >= 2) {
    multiChannel = buildMultiChannelModel({
      userId,
      timeZone,
      samples: beliefSamplesFromHistory(
        capped.map((h) => ({
          text: h.text,
          actual_mins: h.actual_mins,
          created_at: h.created_at,
          completed_at: h.completed_at,
          job_id: h.job_id,
        }))
      ),
      updatedAt,
      precomputedClusters: sharedClusters,
    });
  }

  // S1 — work identity leaves for duration aggregation beyond text clusters.
  const workLeaves = buildWorkLeaves(
    capped.map((h) => ({
      text: h.text,
      actualMins: h.actual_mins,
      completedAt: h.completed_at ?? null,
      createdAt: h.created_at ?? null,
      jobId: h.job_id ?? null,
      locationText: h.location_text ?? null,
      subtaskCount: h.subtask_count ?? null,
      estimateMins: h.estimate_mins ?? null,
    }))
  );

  let anchorSameDayRate = options?.anchorSameDayRate ?? 0.55;
  let flexibleSameDayRate = options?.flexibleSameDayRate ?? 0.4;
  if (
    behaviour &&
    behaviour.sameDaySamples >= 5 &&
    behaviour.sameDayRate != null
  ) {
    const r = behaviour.sameDayRate;
    anchorSameDayRate = Math.min(0.75, Math.max(0.5, r + 0.1));
    flexibleSameDayRate = Math.max(0.25, Math.min(0.45, r - 0.15));
  }

  let blendScale = options?.blendScale ?? 1;
  if (
    behaviour &&
    behaviour.calibrationSampleCount >= 4 &&
    behaviour.estimationLogBias != null &&
    behaviour.estimationLogBias > 0.08
  ) {
    blendScale = Math.min(1.25, blendScale * 1.1);
  }

  return {
    history: capped,
    clusters,
    personalMedian: personalMedianActual(capped),
    behaviourByLabel,
    softFloorMins: options?.softFloorMins ?? 30,
    blendScale,
    calibrationExplain: options?.calibrationExplain ?? null,
    anchorSameDayRate,
    flexibleSameDayRate,
    behaviour,
    personalModel,
    multiChannel,
    workLeaves,
    asOf: options?.updatedAt ?? null,
    timeZone: options?.timezone ?? null,
    durationRules: options?.durationRules ?? [],
  };
}

const taskSignalsCache = new WeakMap<RuntimeObservations, Map<string, TaskSignals>>();
const MAX_TASK_SIGNAL_CACHE_KEYS = 400;

export function lookupTaskSignals(
  text: string,
  runtime: RuntimeObservations,
  context?: { jobId?: string | null; locationText?: string | null }
): TaskSignals {
  const key = `${text}\u0000${context?.jobId ?? ''}\u0000${context?.locationText ?? ''}`;
  let byKey = taskSignalsCache.get(runtime);
  if (!byKey) {
    byKey = new Map();
    taskSignalsCache.set(runtime, byKey);
  }
  const cached = byKey.get(key);
  if (cached) return cached;

  const result = computeTaskSignals(text, runtime, context);
  if (byKey.size >= MAX_TASK_SIGNAL_CACHE_KEYS) {
    const oldest = byKey.keys().next().value;
    if (oldest !== undefined) byKey.delete(oldest);
  }
  byKey.set(key, result);
  return result;
}

function computeTaskSignals(
  text: string,
  runtime: RuntimeObservations,
  context?: { jobId?: string | null; locationText?: string | null }
): TaskSignals {
  const empty: TaskSignals = {
    estimate: null,
    sameDayRate: null,
    sameDaySamples: 0,
    sameDayEvidenceSource: 'none',
    location: null,
    matchedLabel: null,
    explainDuration: null,
    explainBehaviour: null,
    clusterBehaviour: null,
    capacityBiasScale: 1,
    hierarchicalDuration: null,
    regime: null,
    multiChannel: null,
    workLeaf: null,
    workKey: null,
    preferredDayPart: null,
    dayPartSamples: 0,
  };

  const trimmed = text.trim();
  if (trimmed.length === 0) return empty;

  const baseEstimate = suggestEstimate(trimmed, runtime.history, runtime.clusters);
  const standingRule = matchDurationRule(
    trimmed,
    context?.locationText ?? null,
    runtime.durationRules
  );
  const estimate = standingRule
    ? {
        suggestedMins: standingRule.mins,
        confidence: 'high' as const,
        sampleCount: baseEstimate?.sampleCount ?? 0,
        matchedLabel: standingRule.label,
        source: 'measured' as const,
      }
    : baseEstimate;
  const match = findBestCluster(tokenize(trimmed), runtime.clusters);
  const matchedLabel = match?.cluster.label ?? estimate?.matchedLabel ?? null;
  const location = match?.cluster.location ?? null;

  // Infer a preferred period only from repeated explicit intended-time history.
  // Completion timestamps are not a proxy for when work should be scheduled.
  const periodCounts: Record<'morning' | 'midday' | 'afternoon' | 'evening', number> = {
    morning: 0, midday: 0, afternoon: 0, evening: 0,
  };
  const normalizedPlace = (value?: string | null) => (value ?? '').trim().toLocaleLowerCase();
  const contextHistory = runtime.history.filter((sample) =>
    Boolean(context?.jobId && sample.job_id === context.jobId) ||
    Boolean(context?.locationText && normalizedPlace(sample.location_text) === normalizedPlace(context.locationText))
  );
  const textHistory = match
    ? runtime.history.filter((sample) =>
        jaccard(tokenize(trimmed), tokenize(sample.text)) >= MATCH_THRESHOLD
      )
    : [];
  const periodHistory = contextHistory.length >= 3 ? contextHistory : textHistory;
  for (const sample of periodHistory) {
      const clock = typeof sample.intended_time === 'string' ? /^(\d{1,2}):(\d{2})$/.exec(sample.intended_time) : null;
      if (!clock) continue;
      const hour = Number(clock[1]);
      const minute = Number(clock[2]);
      if (hour > 23 || minute > 59) continue;
      const mins = hour * 60 + minute;
      const part = mins < 720 ? 'morning' : mins < 900 ? 'midday' : mins < 1080 ? 'afternoon' : 'evening';
      periodCounts[part] += 1;
  }
  const periodEntries = Object.entries(periodCounts) as Array<[keyof typeof periodCounts, number]>;
  periodEntries.sort((a, b) => b[1] - a[1]);
  const dayPartSamples = periodEntries.reduce((sum, [, count]) => sum + count, 0);
  const preferredDayPart =
    dayPartSamples >= 3 && periodEntries[0][1] / dayPartSamples >= 0.6
      ? periodEntries[0][0]
      : null;

  let sameDayRate: number | null = null;
  let sameDaySamples = 0;
  let sameDayEvidenceSource: TaskSignals['sameDayEvidenceSource'] = 'none';
  if (matchedLabel && runtime.behaviourByLabel[matchedLabel]) {
    const b = runtime.behaviourByLabel[matchedLabel];
    sameDayRate = b.sameDayRate;
    sameDaySamples = b.samples;
    sameDayEvidenceSource = 'text';
  }

  const clusterBehaviour = runtime.behaviour
    ? lookupClusterBehaviour(trimmed, runtime.behaviour)
    : null;

  // Only a matched kind of work carries a hazard. The user-wide rate says
  // nothing about this task, so it never reaches a fit decision.
  const matchedMultiChannel = runtime.multiChannel
    ? lookupMultiChannelBelief(
        trimmed,
        runtime.multiChannel,
        runtime.personalModel?.clusters
      )
    : null;
  const multiChannel =
    matchedMultiChannel && matchedMultiChannel.clusterId != null
      ? matchedMultiChannel
      : null;

  const contextSameDaySamples = contextHistory.filter((sample) => sample.created_at && sample.completed_at);
  if (contextSameDaySamples.length >= 3) {
    sameDaySamples = contextSameDaySamples.length;
    sameDayRate = contextSameDaySamples.filter((sample) =>
      sameCalendarDay(sample.created_at!, sample.completed_at!, runtime.timeZone)
    ).length / contextSameDaySamples.length;
    sameDayEvidenceSource = 'context';
  }

  if (
    clusterBehaviour &&
    contextSameDaySamples.length < 3 &&
    clusterBehaviour.sameDayRate != null &&
    clusterBehaviour.sampleCount >= MIN_BEHAVIOUR_SAMPLES
  ) {
    if (
      sameDaySamples < clusterBehaviour.sampleCount ||
      sameDayRate == null
    ) {
      sameDayRate = clusterBehaviour.sameDayRate;
      sameDaySamples = clusterBehaviour.sampleCount;
      sameDayEvidenceSource = 'text';
    }
  }

  let hierarchicalDuration = runtime.personalModel
    ? lookupHierarchicalDuration(trimmed, runtime.personalModel)
    : null;
  let regime: RegimeDetection | null = null;

  // S1: prefer work identity leaf duration when clean-n is sufficient.
  let workLeaf: WorkLeaf | null = null;
  let workKey: string | null = null;
  const workHit =
    runtime.workLeaves.length > 0
      ? matchWorkLeaf(
          {
            text: trimmed,
            jobId: context?.jobId ?? null,
            locationText: context?.locationText ?? null,
          },
          runtime.workLeaves
        )
      : null;
  if (workHit && workHit.leaf.cleanDurationMins.length >= 2) {
    workLeaf = workHit.leaf;
    workKey = workHit.workKey;
    const mins = workLeaf.cleanDurationMins;
    const n = mins.length;
    const dist = durationFromSamples(mins, 'median');
    if (dist) {
      const strength = priorStrengthForCleanN(n);
      let expected = dist.expectedMins;
      if (n < 4) {
        expected = Math.round(
          shrinkTowardPrior(expected, runtime.softFloorMins, n, strength)
        );
      }
      // A regime shift means the older readings no longer describe the work.
      // The expected minutes then lean on the recent window.
      regime = detectRegimeShift(workLeaf.timedClean);
      if (regime.shifted) {
        const aware = regimeAwareExpectedMins(workLeaf.timedClean, regime);
        if (aware.expectedMins != null) expected = aware.expectedMins;
      }
      const authBand = authorityFromCleanN(n);
      // Evidence quality, not sample count: seven jobs done in one afternoon
      // are one episode repeated, not seven independent readings.
      const completionDays = new Set(
        workLeaf.timedClean.map((t) => t.completedAt.slice(0, 10))
      );
      const sortedDays = [...completionDays].sort();
      const spreadDays =
        sortedDays.length >= 2
          ? Math.round(
              (Date.parse(sortedDays[sortedDays.length - 1]) -
                Date.parse(sortedDays[0])) /
                86_400_000
            )
          : 0;
      const mean = mins.reduce((sum, m) => sum + m, 0) / n;
      const spread = Math.sqrt(
        mins.reduce((sum, m) => sum + (m - mean) ** 2, 0) / n
      );
      // Timings that disagree, and a newest reading that has aged out, both
      // weaken what this work says about its own duration.
      const newestCompletedAt = workLeaf.timedClean.reduce(
        (newest, t) => (t.completedAt > newest ? t.completedAt : newest),
        ''
      );
      const quality = assessEvidenceQuality({
        volume: n,
        independentCount: completionDays.size > 0 ? completionDays.size : n,
        // Evidence gathered inside one quarter still reads as current.
        recency: Math.max(0, 1 - spreadDays / 90),
        consistency: mean > 0 ? Math.max(0, 1 - spread / mean) : null,
        contextCoverage: workLeaf.parts.jobId ? 0.85 : 0.55,
        contradiction: contradictionFromSamples(mins),
        staleness: stalenessFromDate(
          newestCompletedAt || null,
          runtime.asOf ? Date.parse(runtime.asOf) : NaN
        ),
      });
      const authorityLevel =
        authBand === 'established' ? 'high' : authBand === 'forming' ? 'medium' : 'low';
      hierarchicalDuration = {
        distribution: {
          expectedMins: expected,
          interval: dist.interval,
          sampleSize: n,
          method: n < 4 ? 'blended' : dist.method,
        },
        level: 'cluster',
        clusterId: workKey,
        clusterLabel:
          workLeaf.parts.lexicalFingerprint.replace(/\|/g, ' ').trim() ||
          'this kind of work',
        matchScore: 1,
        authority:
          authBand === 'established'
            ? 'strong'
            : authBand === 'forming'
              ? 'suggest'
              : 'observe',
        confidence: {
          ...confidenceProfileFromQuality(quality, {
            specificity: workLeaf.parts.jobId ? 0.85 : 0.55,
          }),
          // Sample count still caps it: a single episode cannot be strong.
          overall: propagateConfidence(authorityLevel, quality.confidence),
        },
        reasons: [
          `work identity n=${n}`,
          workLeaf.parts.jobId ? 'job-scoped' : 'work-scoped',
          ...(regime?.shifted ? regime.reasons : []),
        ],
      };
    }
  }

  let explainDuration: string | null = null;
  if (standingRule) {
    explainDuration = `≈ ${standingRule.mins}m — from your standing rule`;
  }
  const hdDist = hierarchicalDuration?.distribution ?? null;
  if (!explainDuration && workLeaf && hierarchicalDuration && hdDist && (hdDist.sampleSize ?? 0) > 0) {
    const m = hdDist.expectedMins;
    const n = hdDist.sampleSize;
    explainDuration = `≈ ${m}m — ${n} on this work`;
    if (regime?.shifted && regime.recentMedian != null && regime.priorMedian != null) {
      const word = regime.direction === 'up' ? 'slower' : 'faster';
      explainDuration += `; ${word} lately (${Math.round(
        regime.recentMedian
      )}m vs ${Math.round(regime.priorMedian)}m before)`;
    }
  } else if (!explainDuration && hierarchicalDuration && hdDist && (hdDist.sampleSize ?? 0) > 0) {
    const m = hdDist.expectedMins;
    const n = hdDist.sampleSize;
    if (hierarchicalDuration.level === 'cluster') {
      explainDuration = `≈ ${m}m — ${n} similar (${hierarchicalDuration.clusterLabel ?? 'cluster'})`;
    } else if (hierarchicalDuration.level === 'user') {
      explainDuration = `≈ ${m}m typical for you`;
    }
  }
  if (!explainDuration && estimate) {
    if (estimate.source === 'lifecycle') {
      explainDuration = `≈ ${estimate.suggestedMins}m — from how this work usually behaves`;
    } else if (estimate.source === 'mixed') {
      explainDuration = `≈ ${estimate.suggestedMins}m — timed samples + how it behaves`;
    } else {
      explainDuration = `≈ ${estimate.suggestedMins}m — ${estimate.sampleCount} similar`;
    }
  } else if (!explainDuration && runtime.personalMedian != null) {
    explainDuration = `≈ ${runtime.personalMedian}m typical for you`;
  }

  let explainBehaviour: string | null = null;
  // A recorded carry hazard is stronger evidence than a same-day share, so it
  // sets the sentence the day shows when it is available.
  if (
    multiChannel?.carryHazard != null &&
    multiChannel.carryHazard >= 0.45 &&
    multiChannel.totalSampleCount >= 3
  ) {
    explainBehaviour = `Often moves forward (${Math.round(
      multiChannel.carryHazard * 100
    )}% of ${multiChannel.totalSampleCount} similar jobs)`;
  } else if (sameDayRate != null && sameDaySamples >= MIN_BEHAVIOUR_SAMPLES) {
    if (sameDayRate >= runtime.anchorSameDayRate) {
      explainBehaviour = `Usually finished same day (${Math.round(sameDayRate * 100)}%)`;
    } else if (sameDayRate < runtime.flexibleSameDayRate) {
      explainBehaviour = `Often moves forward (${Math.round((1 - sameDayRate) * 100)}% carried)`;
    }
  }

  const capacityBiasScale = capacityBiasScaleFromBehaviour(
    runtime.behaviour,
    trimmed
  );

  return {
    estimate,
    sameDayRate,
    sameDaySamples,
    sameDayEvidenceSource,
    location,
    matchedLabel,
    explainDuration,
    explainBehaviour,
    clusterBehaviour,
    capacityBiasScale,
    hierarchicalDuration,
    regime,
    multiChannel,
    workLeaf,
    workKey,
    preferredDayPart,
    dayPartSamples,
  };
}
