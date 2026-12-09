// lib/thinking/evidence.ts
//
// Evidence capture interface — bridge between pure thinking engine and
// the persistent world. In-memory buffer + Supabase write path.
//
// Phase 2: primary identity is task_id (and prediction id).
// task_text is context / legacy fallback only.

import type { PredictionLogEntry, Confidence } from './types';
import { durationSourceFrom } from './durationQuality';
import {
  assertResolveIdentity,
  DEFAULT_RESOLVE_POLICY,
} from './v3/predictionLifecycle';

const MAX_BUFFER_SIZE = 200;

let buffer: PredictionLogEntry[] = [];

export function logPrediction(
  entry: Omit<PredictionLogEntry, 'id' | 'logged_at'> &
    Partial<Pick<PredictionLogEntry, 'id' | 'logged_at'>>
): PredictionLogEntry {
  const full: PredictionLogEntry = {
    task_id: entry.task_id ?? null,
    model_version: entry.model_version ?? null,
    algorithm_version: entry.algorithm_version ?? null,
    feature_version: entry.feature_version ?? null,
    outcome_kind: entry.outcome_kind ?? null,
    decision_id: entry.decision_id ?? null,
    ...entry,
    logged_at: entry.logged_at ?? new Date().toISOString(),
  };
  buffer.unshift(full);
  if (buffer.length > MAX_BUFFER_SIZE) {
    buffer = buffer.slice(0, MAX_BUFFER_SIZE);
  }
  return full;
}

/**
 * Attach outcome to the most recent open prediction.
 * Prefer taskId; fall back to taskText only for legacy buffer entries.
 */
export function recordOutcome(params: {
  taskId?: string | null;
  taskText?: string | null;
  actualMins: number;
  actualSource?: 'measured' | 'lifecycle' | null;
  outcomeKind?: PredictionLogEntry['outcome_kind'];
}): void {
  const { taskId, taskText, actualMins, actualSource, outcomeKind } = params;
  let entry: PredictionLogEntry | undefined;

  if (taskId) {
    entry = buffer.find(
      (e) => e.task_id === taskId && e.actual_mins === null
    );
  }
  if (!entry && taskText) {
    entry = buffer.find(
      (e) => e.task_text === taskText && e.actual_mins === null
    );
  }
  if (entry) {
    entry.actual_mins = actualMins;
    if (actualSource !== undefined) entry.actual_source = actualSource;
    entry.completed_at = new Date().toISOString();
    if (outcomeKind) entry.outcome_kind = outcomeKind;
  }
}

export function getBuffer(): readonly PredictionLogEntry[] {
  return buffer;
}

export function clearBuffer(): void {
  buffer = [];
}

// ── Ledger read-back ──────────────────────────────────────────────
//
// The buffer is in memory only, so before this existed a reload erased every
// closed loop and calibration fell back to the onboarding prior. Today now
// rehydrates the newest closed rows from prediction_log on load.

export const DEFAULT_LEDGER_LIMIT = MAX_BUFFER_SIZE;

/**
 * Minimal client surface for the ledger read, so tests can pass a fake.
 * `undefined` means "use the app client"; `null` means "no client" (e.g. tests).
 */
export type PredictionLedgerClient = {
  from: (table: string) => any;
};

const LEDGER_COLUMNS =
  'id, user_id, task_id, task_text, cluster_label, cluster_count, ' +
  'estimated_mins, suggested_mins, confidence, actual_mins, actual_source, ' +
  'logged_at, completed_at, outcome_kind, decision_id';

function ledgerLimit(limit: number | undefined): number {
  const value = Math.round(limit ?? DEFAULT_LEDGER_LIMIT);
  return Math.min(MAX_BUFFER_SIZE, Math.max(1, value));
}

/**
 * Read the newest closed predictions for a user. A row is closed when it has a
 * completed_at, so carry / skip / expired results (no measured minutes) come
 * back too. Newest first, bounded so a long history never floods the browser.
 * Never throws: a read failure returns [] and learning keeps the prior.
 */
export async function loadClosedPredictions(params: {
  userId: string;
  limit?: number;
  client?: PredictionLedgerClient | null;
}): Promise<PredictionLogEntry[]> {
  const supabase =
    params.client === undefined ? getSupabaseClient() : params.client;
  if (!supabase || !params.userId) return [];

  const { data, error } = await supabase
    .from('prediction_log')
    .select(LEDGER_COLUMNS)
    .eq('user_id', params.userId)
    .not('completed_at', 'is', null)
    .order('completed_at', { ascending: false })
    .limit(ledgerLimit(params.limit));

  if (error) {
    console.error('[thinking] Failed to read closed predictions:', error);
    return [];
  }

  return ((data ?? []) as any[]).map((row: any) => ({
    ...row,
    actual_source: durationSourceFrom(row.actual_source),
  })) as PredictionLogEntry[];
}

/**
 * Replace the in-memory buffer with closed rows, newest first, no duplicates.
 * Replacing (not appending) keeps one reload from doubling the same rows.
 */
export function seedPredictionBuffer(
  entries: readonly PredictionLogEntry[]
): number {
  const seen = new Set<string>();
  const next: PredictionLogEntry[] = [];
  for (const entry of entries) {
    if (entry.id) {
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
    }
    next.push(entry);
    if (next.length >= MAX_BUFFER_SIZE) break;
  }
  next.sort((a, b) =>
    String(b.logged_at ?? '').localeCompare(String(a.logged_at ?? ''))
  );
  buffer = next;
  return buffer.length;
}

/**
 * Load closed loops from the database and use them for calibration.
 * Returns the number of rows now in the buffer; 0 leaves any in-memory
 * entries alone (offline or a first visit with no history).
 */
export async function hydratePredictionBuffer(params: {
  userId: string;
  limit?: number;
  client?: PredictionLedgerClient | null;
}): Promise<number> {
  const rows = await loadClosedPredictions(params);
  if (rows.length === 0) return 0;
  return seedPredictionBuffer(rows);
}

// ── Supabase ──────────────────────────────────────────────────────

let _supabaseClient: any = null;

function getSupabaseClient() {
  if (!_supabaseClient) {
    try {
      _supabaseClient = require('@/lib/supabaseClient').supabase;
    } catch {
      return null;
    }
  }
  return _supabaseClient;
}

function rowFromEntry(
  entry: Omit<PredictionLogEntry, 'id' | 'logged_at'> &
    Partial<Pick<PredictionLogEntry, 'id' | 'logged_at'>>
) {
  return {
    user_id: entry.user_id,
    task_id: entry.task_id ?? null,
    task_text: entry.task_text,
    cluster_label: entry.cluster_label,
    cluster_count: entry.cluster_count,
    estimated_mins: entry.estimated_mins,
    suggested_mins: entry.suggested_mins,
    confidence: entry.confidence,
    actual_mins: entry.actual_mins,
    actual_source: entry.actual_source ?? null,
    completed_at: entry.completed_at,
    logged_at: entry.logged_at ?? new Date().toISOString(),
    model_version: entry.model_version ?? null,
    algorithm_version: entry.algorithm_version ?? null,
    feature_version: entry.feature_version ?? null,
    outcome_kind: entry.outcome_kind ?? null,
    decision_id: entry.decision_id ?? null,
  };
}

export async function persistPrediction(
  entry: Omit<PredictionLogEntry, 'id' | 'logged_at'> &
    Partial<Pick<PredictionLogEntry, 'id' | 'logged_at'>>,
  client?: PredictionLedgerClient | null
): Promise<PredictionLogEntry | null> {
  const supabase = client === undefined ? getSupabaseClient() : client;
  const full = rowFromEntry(entry);
  if (!supabase) {
    return { ...full, id: 'test-id' } as PredictionLogEntry;
  }
  const { data, error } = await supabase
    .from('prediction_log')
    .insert(full)
    .select()
    .single();
  if (error) {
    console.error('[thinking] Failed to persist prediction:', error);
    return null;
  }
  return data as PredictionLogEntry;
}

/**
 * Close an open prediction by task_id (preferred) or legacy task_text.
 * Updates the row in place so prediction remains immutable in identity
 * while outcome attaches.
 */
export async function resolveOpenPrediction(params: {
  userId: string;
  taskId?: string | null;
  taskText?: string | null;
  actualMins: number;
  actualSource?: 'measured' | 'lifecycle' | null;
  outcomeKind?: PredictionLogEntry['outcome_kind'];
  /** S4: default taskId-only. Set false only for audited legacy recovery. */
  allowTextFallback?: boolean;
}): Promise<PredictionLogEntry | null> {
  const supabase = getSupabaseClient();
  const completedAt = new Date().toISOString();
  const patch = {
    actual_mins: params.actualMins,
    actual_source: params.actualSource ?? null,
    completed_at: completedAt,
    outcome_kind: params.outcomeKind ?? 'done',
  };

  const policy = {
    ...DEFAULT_RESOLVE_POLICY,
    taskIdOnly: params.allowTextFallback === true ? false : true,
  };
  const identity = assertResolveIdentity(
    { taskId: params.taskId, taskText: params.taskText },
    policy
  );

  // S4: without taskId, do not resolve by text under default policy.
  if (!identity.ok && policy.taskIdOnly) {
    if (!supabase) {
      recordOutcome({
        taskId: params.taskId,
        taskText: params.taskText,
        actualMins: params.actualMins,
        outcomeKind: params.outcomeKind,
      });
    }
    return null;
  }

  if (!supabase) {
    recordOutcome({
      taskId: params.taskId,
      taskText: params.taskText,
      actualMins: params.actualMins,
      outcomeKind: params.outcomeKind,
    });
    const hit = buffer.find(
      (e) => params.taskId && e.task_id === params.taskId && e.actual_mins === params.actualMins
    );
    return hit ?? null;
  }

  if (params.taskId) {
    const { data, error } = await supabase
      .from('prediction_log')
      .update(patch)
      .eq('user_id', params.userId)
      .eq('task_id', params.taskId)
      .is('actual_mins', null)
      .order('logged_at', { ascending: false })
      .limit(1)
      .select()
      .maybeSingle();
    if (error) {
      console.error('[thinking] Failed to resolve prediction by task_id:', error);
    } else if (data) {
      return data as PredictionLogEntry;
    }
  }

  // Text fallback only when explicitly allowed (legacy recovery).
  if (params.allowTextFallback === true && params.taskText) {
    const { data, error } = await supabase
      .from('prediction_log')
      .update(patch)
      .eq('user_id', params.userId)
      .eq('task_text', params.taskText)
      .is('actual_mins', null)
      .order('logged_at', { ascending: false })
      .limit(1)
      .select()
      .maybeSingle();
    if (error) {
      console.error('[thinking] Failed to resolve prediction by text:', error);
      return null;
    }
    return (data as PredictionLogEntry) ?? null;
  }

  return null;
}

/**
 * Attach a terminal non-duration outcome (carry / skip / expired) to the
 * newest open prediction for a task. Leaves actual_mins null on purpose: the
 * user never timed the work, so nothing may train as a measurement.
 *
 * Only open rows can be closed, so a second carry on the same task never
 * overwrites the first result.
 */
export async function resolveOpenPredictionOutcome(params: {
  userId: string;
  taskId?: string | null;
  taskText?: string | null;
  outcomeKind: 'carry' | 'skip' | 'expired';
  completedAt?: string;
  /** Legacy recovery only. Default is taskId-only. */
  allowTextFallback?: boolean;
  client?: PredictionLedgerClient | null;
}): Promise<PredictionLogEntry | null> {
  const supabase =
    params.client === undefined ? getSupabaseClient() : params.client;
  const completedAt = params.completedAt ?? new Date().toISOString();
  const patch = { completed_at: completedAt, outcome_kind: params.outcomeKind };
  const policy = {
    ...DEFAULT_RESOLVE_POLICY,
    taskIdOnly: params.allowTextFallback === true ? false : true,
  };
  const identity = assertResolveIdentity(
    { taskId: params.taskId, taskText: params.taskText },
    policy
  );

  if (!identity.ok && policy.taskIdOnly) {
    if (!supabase) {
      recordResolvedOutcome({
        taskId: params.taskId,
        taskText: params.taskText,
        outcomeKind: params.outcomeKind,
        completedAt,
      });
    }
    return null;
  }

  if (!supabase) {
    recordResolvedOutcome({
      taskId: params.taskId,
      taskText: params.taskText,
      outcomeKind: params.outcomeKind,
      completedAt,
    });
    return (
      buffer.find(
        (e) =>
          params.taskId &&
          e.task_id === params.taskId &&
          e.completed_at === completedAt
      ) ?? null
    );
  }

  if (params.taskId) {
    const { data, error } = await supabase
      .from('prediction_log')
      .update(patch)
      .eq('user_id', params.userId)
      .eq('task_id', params.taskId)
      .is('actual_mins', null)
      .is('completed_at', null)
      .order('logged_at', { ascending: false })
      .limit(1)
      .select()
      .maybeSingle();
    if (error) {
      console.error('[thinking] Failed to record a resolved outcome:', error);
    } else if (data) {
      return data as PredictionLogEntry;
    }
  }

  if (params.allowTextFallback === true && params.taskText) {
    const { data, error } = await supabase
      .from('prediction_log')
      .update(patch)
      .eq('user_id', params.userId)
      .eq('task_text', params.taskText)
      .is('actual_mins', null)
      .is('completed_at', null)
      .order('logged_at', { ascending: false })
      .limit(1)
      .select()
      .maybeSingle();
    if (error) {
      console.error('[thinking] Failed to record a resolved outcome:', error);
      return null;
    }
    return (data as PredictionLogEntry) ?? null;
  }

  return null;
}

function recordResolvedOutcome(params: {
  taskId?: string | null;
  taskText?: string | null;
  outcomeKind: 'carry' | 'skip' | 'expired';
  completedAt: string;
}): void {
  let entry: PredictionLogEntry | undefined;
  if (params.taskId) {
    entry = buffer.find(
      (e) =>
        e.task_id === params.taskId &&
        e.actual_mins === null &&
        !e.completed_at
    );
  }
  if (!entry && params.taskText) {
    entry = buffer.find(
      (e) =>
        e.task_text === params.taskText &&
        e.actual_mins === null &&
        !e.completed_at
    );
  }
  if (entry) {
    entry.completed_at = params.completedAt;
    entry.outcome_kind = params.outcomeKind;
  }
}

/**
 * S4: expire open predictions older than horizon (default 14 days).
 * Sets completed_at and marks the outcome 'expired'; leaves actual_mins null —
 * no duration train, but the ledger records that the call never resolved.
 */
export async function expireStaleOpenPredictions(params: {
  userId: string;
  asOf?: string;
  horizonDays?: number;
}): Promise<number> {
  const supabase = getSupabaseClient();
  const asOf = params.asOf ?? new Date().toISOString();
  const horizon = params.horizonDays ?? 14;
  const cutoff = new Date(asOf);
  cutoff.setUTCDate(cutoff.getUTCDate() - horizon);
  const cutoffIso = cutoff.toISOString();

  if (!supabase) {
    let n = 0;
    for (const e of buffer) {
      if (
        e.user_id === params.userId &&
        e.actual_mins == null &&
        !e.completed_at &&
        e.logged_at &&
        e.logged_at < cutoffIso
      ) {
        (e as PredictionLogEntry).completed_at = asOf;
        (e as PredictionLogEntry).outcome_kind = 'expired';
        n++;
      }
    }
    return n;
  }

  const { data, error } = await supabase
    .from('prediction_log')
    .update({ completed_at: asOf, outcome_kind: 'expired' })
    .eq('user_id', params.userId)
    .is('actual_mins', null)
    .is('completed_at', null)
    .lt('logged_at', cutoffIso)
    .select('id');

  if (error) {
    console.error('[thinking] Failed to expire open predictions:', error);
    return 0;
  }
  return data?.length ?? 0;
}

export function recentOutcomes(
  buffer: readonly PredictionLogEntry[],
  limit: number = 20
): PredictionLogEntry[] {
  return buffer
    .filter((e) => e.actual_mins !== null)
    .slice(0, limit);
}

export function accuracySummary(
  buffer: readonly PredictionLogEntry[]
): {
  totalPredictions: number;
  completedPredictions: number;
  averageError: number;
  averageRatio: number;
  overEstimates: number;
  underEstimates: number;
} {
  const completed = buffer.filter((e) => e.actual_mins !== null);
  if (completed.length === 0) {
    return {
      totalPredictions: buffer.length,
      completedPredictions: 0,
      averageError: 0,
      averageRatio: 1,
      overEstimates: 0,
      underEstimates: 0,
    };
  }

  let totalError = 0;
  let totalRatio = 0;
  let over = 0;
  let under = 0;

  for (const entry of completed) {
    const error = Math.abs(entry.actual_mins! - entry.estimated_mins);
    totalError += error;
    totalRatio += entry.actual_mins! / Math.max(entry.estimated_mins, 1);
    if (entry.actual_mins! > entry.estimated_mins) over++;
    else under++;
  }

  return {
    totalPredictions: buffer.length,
    completedPredictions: completed.length,
    averageError: Math.round(totalError / completed.length),
    averageRatio: totalRatio / completed.length,
    overEstimates: over,
    underEstimates: under,
  };
}
