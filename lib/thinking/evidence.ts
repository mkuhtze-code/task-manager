// lib/thinking/evidence.ts
//
// Evidence capture interface — bridge between pure thinking engine and
// the persistent world. In-memory buffer + Supabase write path.
//
// Phase 2: primary identity is task_id (and prediction id).
// task_text is context / legacy fallback only.

import type { PredictionLogEntry, Confidence, OutcomeSource } from './types';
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
    // At capture time there is no outcome yet. Do not send a nullable recent
    // column on every insert; a database without it would reject the row.
    ...(entry.outcome_source ? { outcome_source: entry.outcome_source } : {}),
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

const LEDGER_COLUMNS_BASE =
  'id, user_id, task_id, task_text, cluster_label, cluster_count, ' +
  'estimated_mins, suggested_mins, confidence, actual_mins, actual_source, ' +
  'logged_at, completed_at, outcome_kind, decision_id';
const LEDGER_COLUMNS = LEDGER_COLUMNS_BASE.replace(
  'outcome_kind, decision_id',
  'outcome_kind, outcome_source, decision_id',
);

/**
 * Columns added by recent migrations. Until a database applies them, an
 * outcome write must still succeed. The optional value is dropped and
 * reported; it is never invented and the outcome is never lost.
 */
const OPTIONAL_OUTCOME_COLUMNS = ['outcome_source', 'outcome_recorded_at'] as const;

function missingOptionalOutcomeColumn(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;
  const e = error as { code?: string; message?: string; details?: string; hint?: string };
  const text = [e.message, e.details, e.hint].filter(Boolean).join(' ');
  if (!text) {
    // A bare undefined-column code can only refer to the optional columns
    // this module adds; no required column is optional.
    return e.code === '42703' ? OPTIONAL_OUTCOME_COLUMNS[0] : null;
  }
  const column = OPTIONAL_OUTCOME_COLUMNS.find((name) =>
    new RegExp(`\\b${name}\\b`, 'i').test(text),
  );
  if (!column) return null;
  if (
    e.code === '42703' ||
    e.code === 'PGRST204' ||
    /does not exist|could not find|schema cache|unknown column/i.test(text)
  ) {
    return column;
  }
  return null;
}

/**
 * Run one write, dropping a recent optional column only when the database
 * reports that the column is absent. Any other error is returned unchanged.
 */
async function withOptionalOutcomeColumns(
  payload: Record<string, unknown>,
  run: (payload: Record<string, unknown>) => Promise<{ data: any; error: any }>,
): Promise<{ data: any; error: any; dropped: string[] }> {
  const current: Record<string, unknown> = { ...payload };
  const dropped: string[] = [];
  let lastError: any = null;
  for (let attempt = 0; attempt <= OPTIONAL_OUTCOME_COLUMNS.length; attempt += 1) {
    const result = await run(current);
    if (!result.error) return { ...result, dropped };
    lastError = result.error;
    const column = missingOptionalOutcomeColumn(result.error);
    if (!column || !(column in current)) return { ...result, dropped };
    delete current[column];
    dropped.push(column);
    console.warn(
      `[thinking] ${column} is not in this database; the outcome was written without it. Apply the migration to keep this provenance.`,
    );
  }
  return { data: null, error: lastError, dropped };
}

function ledgerLimit(limit: number | undefined): number {
  const value = Math.round(limit ?? DEFAULT_LEDGER_LIMIT);
  return Math.min(MAX_BUFFER_SIZE, Math.max(1, value));
}

/**
 * Persist an outcome that has no measured minutes: partial, carry, skip or
 * expired. These rows close the loop without training duration.
 *
 * Order of preference:
 *   1. close the newest open prediction for this task (keeps identity);
 *   2. insert an outcome-only row (actual_mins stays null).
 *
 * A missing client is reported as not persisted. It never reports success for
 * a write that did not happen.
 */
export async function persistPlacementOutcome(params: {
  userId: string;
  taskId?: string | null;
  taskText: string;
  estimateMins?: number | null;
  clusterLabel?: string | null;
  outcomeKind: 'partial' | 'carry' | 'skip' | 'expired';
  /** Why this outcome exists. A planner move is not an outcome and has no source. */
  source?: OutcomeSource;
  completedAt?: string;
  client?: PredictionLedgerClient | null;
}): Promise<{
  persisted: boolean;
  reason: string;
  rowId: string | null;
  /** False when the database has no outcome_source column yet. */
  sourceRecorded: boolean;
}> {
  const supabase =
    params.client === undefined ? getSupabaseClient() : params.client;
  const completedAt = params.completedAt ?? new Date().toISOString();
  const taskText = (params.taskText || '').trim();

  if (!supabase) {
    return { persisted: false, reason: 'no_ledger_client', rowId: null, sourceRecorded: false };
  }
  if (!params.userId || !taskText) {
    return { persisted: false, reason: 'missing_identity', rowId: null, sourceRecorded: false };
  }

  const patch = {
    outcome_kind: params.outcomeKind,
    ...(params.source ? { outcome_source: params.source } : {}),
    completed_at: completedAt,
    outcome_recorded_at: completedAt,
  };

  if (params.taskId) {
    const outcome = await withOptionalOutcomeColumns(patch, async (payload) =>
      await supabase
        .from('prediction_log')
        .update(payload)
        .eq('user_id', params.userId)
        .eq('task_id', params.taskId)
        .is('actual_mins', null)
        .select('id')
        .maybeSingle(),
    );
    if (!outcome.error && outcome.data?.id) {
      return {
        persisted: true,
        reason: 'closed_open_prediction',
        rowId: String(outcome.data.id),
        sourceRecorded:
          !!params.source && !outcome.dropped.includes('outcome_source'),
      };
    }
    if (outcome.error) {
      console.error('[thinking] Failed to record placement outcome:', outcome.error);
    }
  }

  const insertPayload = {
    user_id: params.userId,
    task_id: params.taskId ?? null,
    task_text: taskText,
    cluster_label: params.clusterLabel ?? null,
    cluster_count: 0,
    estimated_mins: params.estimateMins ?? 0,
    suggested_mins: null,
    confidence: 'low',
    actual_mins: null,
    actual_source: null,
    logged_at: completedAt,
    completed_at: completedAt,
    outcome_kind: params.outcomeKind,
    outcome_source: params.source ?? null,
    outcome_recorded_at: completedAt,
    model_version: 'outcome-only-v1',
    algorithm_version: 'outcome-only-v1',
    feature_version: 'outcome-only-v1',
    decision_id: null,
  };
  const inserted = await withOptionalOutcomeColumns(insertPayload, async (payload) =>
    await supabase
      .from('prediction_log')
      .insert(payload)
      .select('id')
      .maybeSingle(),
  );
  if (inserted.error) {
    console.error('[thinking] Failed to persist outcome-only row:', inserted.error);
    return { persisted: false, reason: 'write_failed', rowId: null, sourceRecorded: false };
  }
  return {
    persisted: true,
    reason: 'outcome_only_row',
    rowId: inserted.data?.id ? String(inserted.data.id) : null,
    sourceRecorded:
      !!params.source && !inserted.dropped.includes('outcome_source'),
  };
}

/**
 * Read placement outcomes (done with minutes, plus partial/carry/skip/expired)
 * for the read model. Reads by outcome, not by measurement, so an outcome-only
 * row is not silently dropped.
 */
export async function loadPlacementOutcomeRows(params: {
  userId: string;
  limit?: number;
  client?: PredictionLedgerClient | null;
}): Promise<Array<{
  task_text: string | null;
  cluster_label: string | null;
  outcome_kind: string | null;
  outcome_source: OutcomeSource | null;
  actual_mins: number | null;
  completed_at: string | null;
}>> {
  const supabase =
    params.client === undefined ? getSupabaseClient() : params.client;
  if (!supabase || !params.userId) return [];
  const limit = Math.min(MAX_BUFFER_SIZE * 4, Math.max(1, Math.round(params.limit ?? 400)));
  const baseColumns = 'task_text, cluster_label, outcome_kind, actual_mins, completed_at';
  const columnsWithSource =
    'task_text, cluster_label, outcome_kind, outcome_source, actual_mins, completed_at';
  const runRead = (columns: string) =>
    supabase
      .from('prediction_log')
      .select(columns)
      .eq('user_id', params.userId)
      .not('outcome_kind', 'is', null)
      .order('completed_at', { ascending: false })
      .limit(limit);

  let response = await runRead(columnsWithSource);
  if (response.error && missingOptionalOutcomeColumn(response.error)) {
    response = await runRead(baseColumns);
  }
  if (response.error) {
    console.error('[thinking] Failed to read placement outcomes:', response.error);
    return [];
  }
  return ((response.data ?? []) as any[]).map((row) => ({
    ...row,
    outcome_source: (row.outcome_source ?? null) as OutcomeSource | null,
  })) as Array<{
    task_text: string | null;
    cluster_label: string | null;
    outcome_kind: string | null;
    outcome_source: OutcomeSource | null;
    actual_mins: number | null;
    completed_at: string | null;
  }>;
}

/**
 * Read the newest closed predictions (rows that carry an outcome) for a user.
 * Newest first, bounded so a long history never floods the browser.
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

  const runRead = (columns: string) =>
    supabase
      .from('prediction_log')
      .select(columns)
      .eq('user_id', params.userId)
      .not('actual_mins', 'is', null)
      .order('completed_at', { ascending: false })
      .limit(ledgerLimit(params.limit));

  let response = await runRead(LEDGER_COLUMNS);
  if (response.error && missingOptionalOutcomeColumn(response.error)) {
    response = await runRead(LEDGER_COLUMNS_BASE);
  }
  if (response.error) {
    console.error('[thinking] Failed to read closed predictions:', response.error);
    return [];
  }

  return ((response.data ?? []) as any[]).map((row: any) => ({
    ...row,
    outcome_source: row.outcome_source ?? null,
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
    // At capture time there is no outcome yet. Do not send a nullable recent
    // column on every insert; a database without it would reject the row.
    ...(entry.outcome_source ? { outcome_source: entry.outcome_source } : {}),
    decision_id: entry.decision_id ?? null,
  };
}

export async function persistPrediction(
  entry: Omit<PredictionLogEntry, 'id' | 'logged_at'> &
    Partial<Pick<PredictionLogEntry, 'id' | 'logged_at'>>
): Promise<PredictionLogEntry | null> {
  const supabase = getSupabaseClient();
  const full = rowFromEntry(entry);
  if (!supabase) {
    return { ...full, id: 'test-id' } as PredictionLogEntry;
  }
  const { data, error } = await withOptionalOutcomeColumns(full, async (payload) =>
    await supabase
      .from('prediction_log')
      .insert(payload)
      .select()
      .single(),
  );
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
 * S4: expire open predictions older than horizon (default 14 days).
 * Sets completed_at; leaves actual_mins null — no duration train.
 */
export async function expireStaleOpenPredictions(params: {
  userId: string;
  asOf?: string;
  horizonDays?: number;
  client?: PredictionLedgerClient | null;
}): Promise<number> {
  const supabase =
    params.client === undefined ? getSupabaseClient() : params.client;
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
        (e as PredictionLogEntry).outcome_source = 'expiry';
        n++;
      }
    }
    return n;
  }

  // An expired prediction is an outcome, not a measurement. It closes with
  // outcome_kind='expired' and no actual minutes, so no learner can train on
  // it and the read model can count it honestly.
  const { data, error } = await withOptionalOutcomeColumns(
    {
      completed_at: asOf,
      outcome_kind: 'expired',
      outcome_source: 'expiry',
      outcome_recorded_at: asOf,
    },
    async (payload) =>
      await supabase
        .from('prediction_log')
        .update(payload)
        .eq('user_id', params.userId)
        .is('actual_mins', null)
        .is('completed_at', null)
        .lt('logged_at', cutoffIso)
        .select('id'),
  );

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
