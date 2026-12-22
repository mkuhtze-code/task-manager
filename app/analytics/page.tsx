'use client';

import './patterns.css';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { supabase } from '@/lib/supabaseClient';
import GearMenu from '@/components/GearMenu';
import UtilityDone from '@/components/instrument/nav/UtilityDone';
import { buildUserPatterns } from '@/lib/thinking';
import { calibrateFromOutcomes, type SoftCalibration } from '@/lib/thinking/calibration';
import { scoreCalls } from '@/lib/thinking/ledgerCalls';
import {
  buildRuntimeObservations,
  type RuntimeObservations,
} from '@/lib/thinking/runtimeObservations';
import {
  defaultUserProfile,
  profileFromSettings,
  type UserProfile,
} from '@/lib/userProfile';
import type { CompletedTaskFacts, PredictionLogEntry } from '@/lib/thinking/types';
import type { HistoricalTask } from '@/lib/taskIntelligence';
import { matchCluster } from '@/lib/thinking/v3/clusters';

type Scope = 'all' | 'recent';

type DoneTask = {
  id: string;
  text: string;
  source: 'planned' | 'came_up' | null;
  estimate_mins: number | null;
  actual_mins: number | null;
  logged_mins: number | null;
  created_at: string | null;
  completed_at: string | null;
  started_at: string | null;
  surface_date: string | null;
  location_text: string | null;
  lat: number | null;
  lng: number | null;
  job_id: string | null;
  info: string | null;
};

type SubtaskItem = {
  id: string;
  task_id: string;
  mins: number | null;
  done: boolean;
};

type PredictionRow = {
  id: string;
  user_id: string;
  task_id: string | null;
  task_text: string;
  cluster_label: string | null;
  cluster_count: number | null;
  estimated_mins: number;
  suggested_mins: number | null;
  confidence: 'low' | 'medium' | 'high';
  actual_mins: number | null;
  logged_at: string;
  completed_at: string | null;
  model_version: string | null;
  outcome_kind: string | null;
  decision_id: string | null;
};

const DAYS_60 = 60 * 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

function fmtMins(mins: number): string {
  const m = Math.round(mins);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest === 0 ? `${h}h` : `${h}h ${rest}m`;
}

function pct(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function labelOf(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'this kind of work';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

function inScope(iso: string | null, scope: Scope, now: number): boolean {
  if (scope === 'all') return true;
  if (!iso) return false;
  const t = Date.parse(iso);
  return Number.isFinite(t) && t >= now - DAYS_60;
}

const MODEL_MATURITY_LABELS: Record<string, string> = {
  cold: 'Just starting',
  warming: 'Learning',
  forming: 'Taking shape',
  stable: 'Steady',
  drifting: 'Needs review',
  uncertain: 'Low confidence',
};
const LEARNING_PHASE_LABELS: Record<string, string> = {
  prior: 'Starting out',
  early: 'Early learning',
  forming: 'Still forming',
  established: 'Well established',
};

function shortDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function confidenceOf(n: number): 'low' | 'medium' | 'high' {
  if (n >= 7) return 'high';
  if (n >= 3) return 'medium';
  return 'low';
}

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function toEntry(r: PredictionRow): PredictionLogEntry {
  return {
    id: r.id,
    user_id: r.user_id,
    task_id: r.task_id ?? null,
    task_text: r.task_text,
    cluster_label: r.cluster_label,
    cluster_count: r.cluster_count ?? 0,
    estimated_mins: r.estimated_mins,
    suggested_mins: r.suggested_mins,
    confidence: r.confidence,
    actual_mins: r.actual_mins,
    logged_at: r.logged_at,
    completed_at: r.completed_at,
    model_version: r.model_version ?? null,
    decision_id: r.decision_id ?? null,
  };
}

function predictedMinsOf(r: PredictionRow): number | null {
  const suggested = r.suggested_mins;
  if (typeof suggested === 'number' && suggested > 0) return suggested;
  if (typeof r.estimated_mins === 'number' && r.estimated_mins > 0) {
    return r.estimated_mins;
  }
  return null;
}

/* ── Accuracy ring: one dial for the whole record ───────────────── */

function AccuracyRing({
  share,
  total,
}: {
  share: number | null;
  total: number;
}) {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const value = share == null ? 0 : clamp(share, 0, 1);
  const offset = circumference * (1 - value);
  const style = {
    '--pk-ring-circumference': circumference,
    '--pk-ring-offset': offset,
  } as CSSProperties;

  return (
    <div
      className="pk-ring"
      role="img"
      aria-label={
        share == null
          ? 'No closed estimate yet'
          : `${pct(share)} of ${total} closed estimate${total === 1 ? '' : 's'} landed within 20 percent of the real time`
      }
    >
      <svg viewBox="0 0 128 128" aria-hidden="true">
        <defs>
          <linearGradient id="pk-ring-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#4dd6c1" />
            <stop offset="55%" stopColor="#8da8ff" />
            <stop offset="100%" stopColor="#c7b8ff" />
          </linearGradient>
        </defs>
        <circle className="pk-ring-track" cx="64" cy="64" r={radius} />
        <circle
          className="pk-ring-fill"
          cx="64"
          cy="64"
          r={radius}
          style={style}
        />
      </svg>
      <div className="pk-ring-center">
        <strong>{share == null ? '—' : pct(share)}</strong>
        <span>{share == null ? 'no record yet' : 'within 20%'}</span>
      </div>
    </div>
  );
}

/* ── Calibration scatter: said vs took, one dot per closed estimate ── */

type LedgerPair = {
  id: string;
  text: string;
  predicted: number;
  actual: number;
};

function CalibrationScatter({ pairs }: { pairs: LedgerPair[] }) {
  const W = 420;
  const H = 300;
  const PAD = 40;
  const dots = pairs.slice(0, 150);
  const rawMax = Math.max(
    30,
    ...dots.flatMap((p) => [p.predicted, p.actual])
  );
  const step = rawMax <= 60 ? 30 : rawMax <= 180 ? 60 : 120;
  const scaleMax = Math.ceil(rawMax / step) * step;
  const x = (v: number) => PAD + (v / scaleMax) * (W - PAD * 2);
  const y = (v: number) => H - PAD - (v / scaleMax) * (H - PAD * 2);
  const ticks = [0, scaleMax / 2, scaleMax];

  return (
    <svg
      className="pk-scatter"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={`Said time against real time for ${dots.length} closed estimate${dots.length === 1 ? '' : 's'}. Dots near the line were close.`}
    >
      <polygon
        className="pk-scatter-under"
        points={`${x(0)},${y(scaleMax)} ${x(0)},${y(0)} ${x(scaleMax)},${y(0)}`}
      />
      <polygon
        className="pk-scatter-over"
        points={`${x(scaleMax)},${y(0)} ${x(scaleMax)},${y(scaleMax)} ${x(0)},${y(scaleMax)}`}
      />

      {ticks.map((t) => (
        <g key={`tick-${t}`}>
          <line
            className="pk-scatter-grid"
            x1={PAD}
            x2={W - PAD}
            y1={y(t)}
            y2={y(t)}
          />
          <line
            className="pk-scatter-grid"
            x1={x(t)}
            x2={x(t)}
            y1={PAD}
            y2={H - PAD}
          />
          <text className="pk-scatter-tick" x={x(t)} y={H - PAD + 16} textAnchor="middle">
            {t === 0 ? '0' : fmtMins(t)}
          </text>
          <text className="pk-scatter-tick" x={PAD - 8} y={y(t) + 3} textAnchor="end">
            {t === 0 ? '0' : fmtMins(t)}
          </text>
        </g>
      ))}

      <line
        className="pk-scatter-line"
        x1={x(0)}
        y1={y(0)}
        x2={x(scaleMax)}
        y2={y(scaleMax)}
      />

      {dots.map((p) => {
        const held = Math.abs(p.actual / Math.max(p.predicted, 1) - 1) <= 0.2;
        return (
          <circle
            key={p.id}
            className={held ? 'pk-scatter-dot held' : 'pk-scatter-dot'}
            cx={x(p.predicted)}
            cy={y(p.actual)}
            r={held ? 4 : 4.5}
          >
            <title>
              {`${p.text}: said ${fmtMins(p.predicted)}, took ${fmtMins(p.actual)}`}
            </title>
          </circle>
        );
      })}

      <text
        className="pk-scatter-axis"
        x={(PAD + W) / 2}
        y={H - 6}
        textAnchor="middle"
      >
        time it said
      </text>
      <text
        className="pk-scatter-axis"
        x={12}
        y={PAD - 18}
        textAnchor="start"
      >
        time it took
      </text>
    </svg>
  );
}

/* ── 14-day rhythm ──────────────────────────────────────────────── */

type RhythmDay = {
  key: string;
  weekday: string;
  label: string;
  count: number;
  isToday: boolean;
};

function DayRhythm({ days }: { days: RhythmDay[] }) {
  const max = Math.max(1, ...days.map((d) => d.count));
  return (
    <div
      className="pk-rhythm"
      role="img"
      aria-label={`Finished work on each of the last ${days.length} days`}
    >
      {days.map((d, i) => (
        <div
          key={d.key}
          className={d.isToday ? 'pk-rhythm-col is-today' : 'pk-rhythm-col'}
          title={`${d.label}: ${d.count} finished`}
        >
          <span className="pk-rhythm-count">{d.count > 0 ? d.count : ''}</span>
          <span
            className="pk-rhythm-bar"
            data-empty={d.count === 0}
            style={{
              height: `${Math.max(4, (d.count / max) * 100)}%`,
              animationDelay: `${i * 28}ms`,
            }}
          />
          <span className="pk-rhythm-day">{d.weekday}</span>
        </div>
      ))}
    </div>
  );
}

/* ── Belief card parts ──────────────────────────────────────────── */

function RangeBar({
  low,
  mins,
  high,
}: {
  low: number | null;
  mins: number | null;
  high: number | null;
}) {
  if (low == null || mins == null || high == null || high <= 0) return null;
  const max = Math.max(high, mins) * 1.15;
  const left = clamp(low / max, 0, 1) * 100;
  const right = clamp(high / max, 0, 1) * 100;
  const mid = clamp(mins / max, 0, 1) * 100;
  return (
    <div className="pk-range" aria-hidden="true">
      <span className="pk-range-track" />
      <span
        className="pk-range-zone"
        style={{ left: `${left}%`, width: `${Math.max(2, right - left)}%` }}
      />
      <span className="pk-range-dot" style={{ left: `${mid}%` }} />
    </div>
  );
}

function ConfidenceDots({ level }: { level: BeliefCard['confidence'] }) {
  const filled = level === 'high' ? 3 : level === 'medium' ? 2 : 1;
  return (
    <span className="pk-conf" aria-label={`${level} confidence`}>
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className={i < filled ? 'pk-conf-dot on' : 'pk-conf-dot'}
        />
      ))}
    </span>
  );
}

function SectionHead({
  title,
  sub,
  count,
}: {
  title: string;
  sub: string;
  count?: number;
}) {
  return (
    <div className="pk-sec-head">
      <div className="pk-sec-titles">
        <h2 className="pk-sec-title">{title}</h2>
        <p className="pk-sec-sub">{sub}</p>
      </div>
      {typeof count === 'number' ? (
        <span className="pk-sec-count">{count}</span>
      ) : null}
    </div>
  );
}

type BeliefCard = {
  clusterId: string;
  label: string;
  /** A real task from this group. Reads better than the engine's token label. */
  example: string | null;
  mins: number | null;
  low: number | null;
  high: number | null;
  cleanSamples: number;
  totalSamples: number;
  sameDayRate: number | null;
  sameDaySamples: number;
  carryRate: number | null;
  spreadMins: number | null;
  bias: number | null;
  consistency: number | null;
  highVariance: boolean;
  confidence: 'low' | 'medium' | 'high';
};

function BeliefView({ card }: { card: BeliefCard }) {
  const carry = card.carryRate;
  const consequence =
    card.mins == null
      ? 'Dokkit has seen this work, but not enough timed runs to set a time.'
      : carry != null && carry >= 0.5
        ? `Capture offers ${fmtMins(card.mins)}. Today keeps room for this to move to the next day.`
        : `Capture offers ${fmtMins(card.mins)}. Today holds that much room for it.`;

  return (
    <article className="pk-belief">
      <div className="pk-belief-head">
        <h3 className="pk-belief-title">{card.example ?? labelOf(card.label)}</h3>
        <div className="pk-belief-right">
          <ConfidenceDots level={card.confidence} />
          <span className="pk-belief-time">
            {card.mins != null ? `≈ ${fmtMins(card.mins)}` : 'no time yet'}
          </span>
        </div>
      </div>

      <RangeBar low={card.low} mins={card.mins} high={card.high} />

      <ul className="pk-belief-facts">
        <li>
          <strong>{card.totalSamples}</strong>{' '}
          {card.totalSamples === 1 ? 'time' : 'times'}
        </li>
        {card.cleanSamples > 0 ? (
          <li>
            <strong>{card.cleanSamples}</strong> timed
          </li>
        ) : null}
        {card.sameDayRate != null ? (
          <li>
            <strong>{pct(card.sameDayRate)}</strong> same day
          </li>
        ) : null}
        {carry != null && carry >= 0.15 ? (
          <li>
            <strong>{pct(carry)}</strong> moved on
          </li>
        ) : null}
        {card.spreadMins != null ? (
          <li>
            ± <strong>{card.spreadMins}m</strong>
          </li>
        ) : null}
      </ul>

      <p className="pk-belief-use">{consequence}</p>

      <details className="pk-evidence">
        <summary>Evidence</summary>
        <dl className="pk-evidence-grid">
          <div>
            <dt>Timed runs</dt>
            <dd>{card.cleanSamples}</dd>
          </div>
          <div>
            <dt>All runs</dt>
            <dd>{card.totalSamples}</dd>
          </div>
          {card.low != null && card.high != null ? (
            <div>
              <dt>Range</dt>
              <dd>
                {fmtMins(card.low)}–{fmtMins(card.high)}
              </dd>
            </div>
          ) : null}
          {card.consistency != null ? (
            <div>
              <dt>Steadiness</dt>
              <dd>{pct(card.consistency)}</dd>
            </div>
          ) : null}
          {card.bias != null ? (
            <div>
              <dt>Estimate bias</dt>
              <dd>
                {card.bias >= 0 ? '+' : ''}
                {Math.round(card.bias * 100)}%
              </dd>
            </div>
          ) : null}
          <div>
            <dt>Confidence</dt>
            <dd className="cap">{card.confidence}</dd>
          </div>
          <div>
            <dt>Group</dt>
            <dd className="cap">{card.label}</dd>
          </div>
        </dl>
        <p className="pk-evidence-note">
          {card.highVariance
            ? 'Times for this work change a lot, so the range stays wide.'
            : 'Times for this work stay close together.'}
        </p>
      </details>
    </article>
  );
}

export default function Analytics() {
  const [session, setSession] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tasks, setTasks] = useState<DoneTask[]>([]);
  const [subtasks, setSubtasks] = useState<SubtaskItem[]>([]);
  const [predictions, setPredictions] = useState<PredictionRow[]>([]);
  const [profile, setProfile] = useState<UserProfile>(() => defaultUserProfile());
  const [timezone, setTimezone] = useState<string | null>(null);
  const [scope, setScope] = useState<Scope>('all');
  const [loadedAt, setLoadedAt] = useState<string>(() => new Date().toISOString());

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
  }, []);

  useEffect(() => {
    if (session) void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  async function loadData() {
    setLoading(true);
    setError(null);
    const userId = session.user.id;

    const { data: taskData, error: taskErr } = await supabase
      .from('tasks')
      .select('*')
      .eq('user_id', userId)
      .eq('status', 'done')
      .order('completed_at', { ascending: false })
      .limit(500);

    if (taskErr) {
      console.error(taskErr);
      setError("Couldn't load — tap to retry");
      setLoading(false);
      return;
    }

    const loadedTasks: DoneTask[] = (taskData as DoneTask[]) || [];
    const taskIds = loadedTasks.map((t) => t.id);

    let loadedSubtasks: SubtaskItem[] = [];
    if (taskIds.length > 0) {
      const { data: subtaskData } = await supabase
        .from('subtasks')
        .select('id, task_id, mins, done')
        .in('task_id', taskIds);
      loadedSubtasks = (subtaskData as SubtaskItem[]) || [];
    }

    // Settings carry the onboarding priors the rest of the app runs on.
    let settingsRow: Record<string, unknown> | null = null;
    try {
      const { data } = await supabase
        .from('user_settings')
        .select('*')
        .eq('user_id', userId)
        .maybeSingle();
      settingsRow = (data as Record<string, unknown>) ?? null;
    } catch {
      /* optional */
    }

    // The ledger: every estimate the engine made, plus the real time.
    let loadedPredictions: PredictionRow[] = [];
    const { data: predData, error: predErr } = await supabase
      .from('prediction_log')
      .select('*')
      .eq('user_id', userId)
      .order('logged_at', { ascending: false })
      .limit(500);
    if (predErr) {
      console.error(predErr);
    } else {
      loadedPredictions = (predData as PredictionRow[]) || [];
    }

    setTasks(loadedTasks);
    setSubtasks(loadedSubtasks);
    setPredictions(loadedPredictions);
    setProfile(
      settingsRow ? profileFromSettings(settingsRow as never) : defaultUserProfile()
    );
    setTimezone(
      typeof settingsRow?.timezone === 'string'
        ? (settingsRow.timezone as string)
        : null
    );
    setLoadedAt(new Date().toISOString());
    setLoading(false);
  }

  const now = useMemo(() => Date.parse(loadedAt) || Date.now(), [loadedAt]);

  const scopedTasks = useMemo(
    () => tasks.filter((t) => inScope(t.completed_at, scope, now)),
    [tasks, scope, now]
  );

  const scopedPredictions = useMemo(
    () =>
      predictions.filter((p) =>
        inScope(p.completed_at ?? p.logged_at, scope, now)
      ),
    [predictions, scope, now]
  );

  const subtasksByTask = useMemo(() => {
    const map: Record<string, SubtaskItem[]> = {};
    for (const s of subtasks) (map[s.task_id] ||= []).push(s);
    return map;
  }, [subtasks]);

  const history: HistoricalTask[] = useMemo(
    () =>
      scopedTasks.map((t) => {
        const subs = subtasksByTask[t.id] || [];
        return {
          text: t.text,
          actual_mins: t.actual_mins ?? 0,
          created_at: t.created_at,
          completed_at: t.completed_at,
          estimate_mins: t.estimate_mins,
          logged_mins: t.logged_mins,
          surface_date: t.surface_date,
          source: t.source,
          location_text: t.location_text,
          job_id: t.job_id,
          subtask_count: subs.length,
        };
      }),
    [scopedTasks, subtasksByTask]
  );

  const entries: PredictionLogEntry[] = useMemo(
    () => scopedPredictions.map(toEntry),
    [scopedPredictions]
  );

  const engine: {
    runtime: RuntimeObservations;
    calibration: SoftCalibration;
  } = useMemo(() => {
    try {
      const calibration = calibrateFromOutcomes(
        entries,
        profile.softFloorBaseMins
      );
      const runtime = buildRuntimeObservations(history, {
        softFloorMins: calibration.softFloorMins,
        blendScale: calibration.blendScale,
        calibrationExplain: calibration.explain,
        anchorSameDayRate: profile.anchorSameDayRate,
        flexibleSameDayRate: profile.flexibleSameDayRate,
        userId: session?.user?.id,
        updatedAt: loadedAt,
        timezone: timezone ?? undefined,
      });
      return { runtime, calibration };
    } catch (err) {
      console.error('[Patterns] engine build failed', err);
      return {
        runtime: buildRuntimeObservations([]),
        calibration: calibrateFromOutcomes([], profile.softFloorBaseMins),
      };
    }
  }, [entries, history, profile, session, loadedAt, timezone]);

  const { runtime, calibration } = engine;

  const behaviour = runtime.behaviour;

  const beliefs: BeliefCard[] = useMemo(() => {
    const model = runtime.personalModel;
    if (!model) return [];
    const slices = new Map(
      (behaviour?.clusters ?? []).map((c) => [c.clusterId, c])
    );

    // The engine labels a group from weighted tokens, which can read like
    // "ashworth holloway bramble". Name it with a real task instead.
    const seen = new Map<string, Map<string, number>>();
    for (const row of runtime.history) {
      const match = matchCluster(row.text, model.clusters);
      if (!match) continue;
      const byText = seen.get(match.cluster.clusterId) ?? new Map<string, number>();
      byText.set(row.text, (byText.get(row.text) ?? 0) + 1);
      seen.set(match.cluster.clusterId, byText);
    }
    const exampleFor = (clusterId: string): string | null => {
      const byText = seen.get(clusterId);
      if (!byText || byText.size === 0) return null;
      const ranked = [...byText.entries()].sort(
        (a, b) => b[1] - a[1] || a[0].length - b[0].length
      );
      return ranked[0][0];
    };

    return model.clusters
      .filter((c) => c.durationSamples.length >= 2 || c.sampleCount >= 3)
      .map((c) => {
        const slice = slices.get(c.clusterId) ?? null;
        const clean = c.durationSamples.length;
        const sameDayRate = c.sameDayRate;
        return {
          clusterId: c.clusterId,
          label: c.label,
          example: exampleFor(c.clusterId),
          mins: c.duration?.expectedMins ?? null,
          low: c.duration?.interval.low ?? null,
          high: c.duration?.interval.high ?? null,
          cleanSamples: clean,
          totalSamples: c.sampleCount,
          sameDayRate,
          sameDaySamples: c.sameDaySamples,
          carryRate:
            slice?.carryRate ??
            (sameDayRate != null && c.sameDaySamples >= 2
              ? 1 - sameDayRate
              : null),
          spreadMins: slice?.durationDispersionMins ?? null,
          bias: slice?.estimationLogBias ?? null,
          consistency: c.consistency,
          highVariance: slice?.highVariance ?? false,
          confidence: confidenceOf(clean),
        };
      })
      .sort((a, b) => b.totalSamples - a.totalSamples)
      .slice(0, 10);
  }, [runtime, behaviour]);

  const usage = useMemo(() => {
    const facts: CompletedTaskFacts[] = scopedTasks.map((t) => {
      const subs = subtasksByTask[t.id] || [];
      return {
        text: t.text,
        status: 'done' as const,
        source: t.source === 'came_up' ? 'came_up' : 'planned',
        estimate_mins: t.estimate_mins || 0,
        actual_mins: t.actual_mins ?? null,
        logged_mins: t.logged_mins || 0,
        created_at: t.created_at || new Date().toISOString(),
        completed_at: t.completed_at,
        started_at: t.started_at,
        surface_date: t.surface_date,
        location_text: t.location_text,
        lat: t.lat,
        lng: t.lng,
        job_id: t.job_id,
        info: t.info,
        subtaskCount: subs.length,
        subtaskDoneCount: subs.filter((s) => s.done).length,
        subtaskTotalMins: subs.reduce((sum, s) => sum + (s.mins || 0), 0),
      };
    });
    return buildUserPatterns(facts);
  }, [scopedTasks, subtasksByTask]);

  const ledger = useMemo(() => {
    const pairs = scopedPredictions
      .map((p) => {
        const predicted = predictedMinsOf(p);
        if (predicted == null) return null;
        if (typeof p.actual_mins !== 'number' || p.actual_mins <= 0) return null;
        return {
          id: p.id,
          decisionId: p.decision_id,
          text: p.task_text,
          label: p.cluster_label,
          predicted,
          actual: p.actual_mins,
          ratio: p.actual_mins / predicted,
          when: p.completed_at ?? p.logged_at,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x != null);

    const ratios = pairs.map((p) => p.ratio);
    const medianRatio = median(ratios);
    const within20 =
      ratios.length > 0
        ? ratios.filter((r) => Math.abs(r - 1) <= 0.2).length / ratios.length
        : null;
    const misses = pairs.map((p) => Math.abs(p.actual - p.predicted));
    const medianMiss = median(misses);

    const byCluster = new Map<
      string,
      { label: string; ratios: number[] }
    >();
    for (const p of pairs) {
      const label = (p.label ?? '').trim();
      if (!label) continue;
      const row = byCluster.get(label);
      if (row) row.ratios.push(p.ratio);
      else byCluster.set(label, { label, ratios: [p.ratio] });
    }
    const clusterRows = [...byCluster.values()]
      .filter((c) => c.ratios.length >= 2)
      .map((c) => ({
        label: c.label,
        n: c.ratios.length,
        medianRatio: median(c.ratios) ?? 1,
      }))
      .sort((a, b) => b.n - a.n)
      .slice(0, 6);

    const open = scopedPredictions.filter(
      (p) => p.actual_mins == null && p.completed_at == null
    ).length;

    return {
      pairs,
      medianRatio,
      within20,
      medianMiss,
      clusterRows,
      open,
      recent: pairs.slice(0, 8),
    };
  }, [scopedPredictions]);

  const rhythm = useMemo(() => {
    const byKey = new Map<string, number>();
    for (const t of scopedTasks) {
      if (!t.completed_at) continue;
      const d = new Date(t.completed_at);
      if (Number.isNaN(d.getTime())) continue;
      const key = dayKey(d);
      byKey.set(key, (byKey.get(key) ?? 0) + 1);
    }

    const today = new Date(now);
    const days: RhythmDay[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      days.push({
        key: dayKey(d),
        weekday: d.toLocaleDateString(undefined, { weekday: 'narrow' }),
        label: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
        count: byKey.get(dayKey(d)) ?? 0,
        isToday: i === 0,
      });
    }

    const finishedBetween = (from: number, to: number) =>
      scopedTasks.filter((t) => {
        if (!t.completed_at) return false;
        const ts = Date.parse(t.completed_at);
        return Number.isFinite(ts) && ts >= now - from && ts < now - to;
      }).length;

    return {
      days,
      thisWeek: finishedBetween(7 * DAY_MS, 0),
      lastWeek: finishedBetween(14 * DAY_MS, 7 * DAY_MS),
    };
  }, [scopedTasks, now]);

  // One call per decision id. A re-estimate of the same call counts once.
  const calls = useMemo(
    () =>
      scoreCalls(
        ledger.pairs.map((pair) => ({
          id: pair.id,
          decisionId: pair.decisionId,
          text: pair.text,
          predicted: pair.predicted,
          actual: pair.actual,
          when: pair.when,
        }))
      ),
    [ledger]
  );

  const bias = behaviour?.estimationLogBias ?? null;
  const biasPct =
    bias != null && Number.isFinite(bias) ? Math.exp(bias) : null;

  const completedCount = scopedTasks.length;
  const knownKinds = beliefs.length;
  const lowConfidenceKinds = beliefs.filter(
    (b) => b.confidence === 'low'
  ).length;
  const weekDelta = rhythm.thisWeek - rhythm.lastWeek;

  const summary = useMemo(() => {
    const learned =
      knownKinds > 0
        ? `Dokkit has learned ${knownKinds} kind${knownKinds === 1 ? '' : 's'} of work from ${completedCount} finished tasks.`
        : `Dokkit has ${completedCount} finished ${completedCount === 1 ? 'task' : 'tasks'} to read. No kind of work has enough evidence yet.`;
    if (ledger.medianRatio != null && ledger.pairs.length >= 3) {
      return `${learned} Of ${ledger.pairs.length} checked jobs, ${pct(
        ledger.within20 ?? 0
      )} landed within 20% of the real time.`;
    }
    return `${learned} It has not closed enough estimates against real time to report accuracy.`;
  }, [knownKinds, completedCount, ledger]);

  const heroLine =
    ledger.within20 == null
      ? 'The record starts with your first closed estimate.'
      : ledger.within20 >= 0.6
        ? 'Time calls are holding.'
        : ledger.within20 >= 0.35
          ? 'The range is getting tighter.'
          : 'It still guesses wide. Keep closing loops.';

  const callShare =
    calls.total >= 5 && calls.share != null ? pct(calls.share) : `${calls.held}/${calls.total}`;

  const hasAny =
    beliefs.length > 0 ||
    ledger.pairs.length > 0 ||
    (behaviour != null && behaviour.calibrationSampleCount > 0) ||
    completedCount > 0;

  if (!session) {
    return (
      <div className="app-shell patterns-shell">
        <div className="app-header">
          <div className="app-header-left">
            <UtilityDone href="/" />
            <h1 className="app-title">Patterns</h1>
          </div>
        </div>
        <p className="pk-sign-in">Sign in to see patterns.</p>
      </div>
    );
  }

  return (
    <div className="app-shell patterns-shell">
      <header className="pk-header">
        <div className="pk-header-row">
          <UtilityDone href="/" />
          <div className="pk-title-block">
            <span className="pk-kicker">Understanding</span>
            <h1 className="pk-title">Patterns</h1>
          </div>
          <div className="pk-header-right">
            <div className="pk-scope" role="group" aria-label="Evidence window">
              <button
                type="button"
                className={scope === 'all' ? 'pk-scope-btn active' : 'pk-scope-btn'}
                aria-pressed={scope === 'all'}
                onClick={() => setScope('all')}
              >
                All time
              </button>
              <button
                type="button"
                className={scope === 'recent' ? 'pk-scope-btn active' : 'pk-scope-btn'}
                aria-pressed={scope === 'recent'}
                onClick={() => setScope('recent')}
              >
                60 days
              </button>
            </div>
            <GearMenu userId={session?.user.id ?? null} />
          </div>
        </div>
      </header>

      {error ? (
        <button
          type="button"
          className="recalc-error"
          onClick={() => void loadData()}
          disabled={loading}
        >
          {error}
        </button>
      ) : null}

      {loading ? (
        <div className="pk-loading" aria-busy="true">
          <div className="pk-skel tall" />
          <div className="pk-skel" />
          <div className="pk-skel short" />
        </div>
      ) : (
        <div className="pk-body">
          <section className="pk-hero" aria-label="Model performance">
            <div className="pk-hero-glow" aria-hidden="true" />
            <div className="pk-hero-ring-wrap">
              <AccuracyRing
                share={ledger.within20}
                total={ledger.pairs.length}
              />
              <p className="pk-hero-ring-note">
                {ledger.pairs.length} closed estimate
                {ledger.pairs.length === 1 ? '' : 's'} {scope === 'recent' ? 'in 60 days' : 'all time'}
              </p>
            </div>

            <div className="pk-hero-copy">
              <span className="pk-kicker pk-kicker-light">Model performance</span>
              <h2 className="pk-hero-title">{heroLine}</h2>
              <p className="pk-hero-line">{summary}</p>

              <div className="pk-kpis">
                <div className="pk-kpi">
                  <span className="pk-kpi-label">Tasks closed</span>
                  <strong className="pk-kpi-value">{completedCount}</strong>
                  <span className="pk-kpi-foot">
                    {rhythm.thisWeek} this week
                    {rhythm.lastWeek === 0
                      ? ' · first week'
                      : weekDelta === 0
                        ? ' · same as last week'
                        : ` · ${weekDelta > 0 ? '+' : '−'}${Math.abs(weekDelta)} vs last week`}
                  </span>
                </div>

                <div className="pk-kpi">
                  <span className="pk-kpi-label">Typical miss</span>
                  <strong className="pk-kpi-value">
                    {ledger.medianMiss != null ? fmtMins(ledger.medianMiss) : '—'}
                  </strong>
                  <span className="pk-kpi-foot">off the real time</span>
                </div>

                <div className="pk-kpi">
                  <span className="pk-kpi-label">Same-day finish</span>
                  <strong className="pk-kpi-value">
                    {behaviour?.sameDayRate != null ? pct(behaviour.sameDayRate) : '—'}
                  </strong>
                  <span className="pk-kpi-foot">
                    {behaviour?.sameDaySamples
                      ? `from ${behaviour.sameDaySamples} jobs`
                      : 'needs 2 jobs'}
                  </span>
                </div>

                <div className="pk-kpi">
                  <span className="pk-kpi-label">Moved on</span>
                  <strong className="pk-kpi-value">
                    {behaviour?.carryRate != null ? pct(behaviour.carryRate) : '—'}
                  </strong>
                  <span className="pk-kpi-foot">carried to a later day</span>
                </div>
              </div>
            </div>
          </section>

          <div className="pk-layout">
            <main className="pk-main">
              <section className="pk-section pk-card">
                <SectionHead
                  title="Prediction record"
                  sub="Every estimate Dokkit made, then the real time the work took. The closer a dot sits to the line, the better the call."
                  count={ledger.pairs.length}
                />
                {ledger.pairs.length === 0 ? (
                  <p className="pk-empty-note">
                    No estimate has a real time yet. Finish a task after Dokkit
                    suggests a time and it lands here.
                  </p>
                ) : (
                  <>
                    <div className="pk-record">
                      <div className="pk-record-chart">
                        <CalibrationScatter pairs={ledger.pairs} />
                        <div className="pk-chart-legend">
                          <span className="pk-legend-item">
                            <span className="pk-legend-dot held" /> within 20%
                          </span>
                          <span className="pk-legend-item">
                            <span className="pk-legend-dot" /> missed
                          </span>
                          <span className="pk-legend-line" /> as said
                        </div>
                      </div>

                      <div className="pk-record-side">
                        <div className="pk-stat">
                          <strong>{pct(ledger.within20 ?? 0)}</strong>
                          <span>landed within 20%</span>
                        </div>
                        <div className="pk-stat">
                          <strong>
                            {ledger.medianRatio != null
                              ? `${ledger.medianRatio.toFixed(2)}×`
                              : '—'}
                          </strong>
                          <span>real time vs said</span>
                        </div>
                        <div className="pk-stat">
                          <strong>{callShare}</strong>
                          <span>
                            {calls.total >= 5 ? 'of calls held' : 'calls held so far'}
                          </span>
                        </div>
                        <p className="pk-note">
                          {calls.total >= 5
                            ? `${calls.tooLong} ran longer, ${calls.tooShort} ran shorter${calls.reEstimated > 0 ? `, ${calls.reEstimated} re-estimated` : ''}.`
                            : `It needs five calls before a share means much. ${calls.tooLong} ran longer, ${calls.tooShort} ran shorter.`}
                        </p>
                      </div>
                    </div>

                    {ledger.clusterRows.length > 0 ? (
                      <ul className="pk-acc-clusters">
                        {ledger.clusterRows.map((row) => (
                          <li key={row.label}>
                            <span className="pk-acc-label">{row.label}</span>
                            <span className="pk-acc-n">{row.n} checked</span>
                            <span className="pk-acc-value">
                              {row.medianRatio.toFixed(2)}×
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : null}

                    <ol className="pk-ledger">
                      {ledger.recent.map((row) => {
                        const delta = row.actual - row.predicted;
                        return (
                          <li key={row.id} className="pk-ledger-row">
                            <div className="pk-ledger-main">
                              <span className="pk-ledger-text">{row.text}</span>
                              <span className="pk-ledger-when">
                                {shortDate(row.when)}
                              </span>
                            </div>
                            <div className="pk-ledger-nums">
                              <span className="pk-ledger-pred">
                                said {fmtMins(row.predicted)}
                              </span>
                              <span className="pk-ledger-arrow" aria-hidden="true">
                                →
                              </span>
                              <span className="pk-ledger-actual">
                                took {fmtMins(row.actual)}
                              </span>
                              <span
                                className={
                                  Math.abs(delta) <= row.predicted * 0.2
                                    ? 'pk-ledger-delta is-close'
                                    : 'pk-ledger-delta'
                                }
                              >
                                {delta === 0
                                  ? 'exact'
                                  : `${delta > 0 ? '+' : '−'}${fmtMins(
                                      Math.abs(delta)
                                    )}`}
                              </span>
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  </>
                )}
                {ledger.open > 0 ? (
                  <p className="pk-note">
                    {ledger.open} estimate{ledger.open === 1 ? '' : 's'} still
                    open. They join this list when you finish the work.
                  </p>
                ) : null}
              </section>

              <section className="pk-section pk-card">
                <SectionHead
                  title="The last 14 days"
                  sub="Finished work, day by day. The shape shows your real rhythm, not the one a plan asked for."
                />
                <div className="pk-rhythm-wrap">
                  <DayRhythm days={rhythm.days} />
                </div>
                <div className="pk-rhythm-foot">
                  <span>
                    <strong>{rhythm.thisWeek}</strong> this week
                  </span>
                  <span>
                    <strong>{rhythm.lastWeek}</strong> the week before
                  </span>
                  <span>
                    <strong>{completedCount}</strong>{' '}
                    {scope === 'recent' ? 'in 60 days' : 'all time'}
                  </span>
                </div>
              </section>

              <section className="pk-section pk-card">
                <SectionHead
                  title="What it has learned"
                  sub="Each card is one kind of work, the time it takes, and what changes because of it"
                  count={beliefs.length}
                />
                {beliefs.length === 0 ? (
                  <p className="pk-empty-note">
                    No kind of work has enough evidence yet. Complete a few tasks
                    with a timer or a real time to start.
                  </p>
                ) : (
                  <div className="pk-belief-list">
                    {beliefs.map((card) => (
                      <BeliefView key={card.clusterId} card={card} />
                    ))}
                  </div>
                )}
              </section>

              <section className="pk-section pk-card">
                <SectionHead
                  title="How you work"
                  sub="What Dokkit adjusts around, beyond single jobs"
                />
                {!hasAny ? (
                  <p className="pk-empty-note">
                    Still gathering evidence. Keep completing work.
                  </p>
                ) : (
                  <ul className="pk-facts">
                    <li className="pk-fact">
                      <span className="pk-fact-lbl">Estimate bias</span>
                      <span className="pk-fact-val">
                        {biasPct != null
                          ? `${biasPct >= 1 ? '+' : '−'}${Math.abs(
                              Math.round((biasPct - 1) * 100)
                            )}%`
                          : '—'}
                      </span>
                      <p className="pk-fact-note">
                        {biasPct == null
                          ? 'No task has both an estimate and a real time yet.'
                          : biasPct > 1.03
                            ? 'Work takes longer than the estimate. Dokkit plans more room and leans on history.'
                            : biasPct < 0.97
                              ? 'Work finishes faster than the estimate. Dokkit plans less room and trusts the typed number more.'
                              : 'Estimates match real time. Dokkit keeps both sides even.'}
                      </p>
                    </li>

                    <li className="pk-fact">
                      <span className="pk-fact-lbl">Same-day finish</span>
                      <span className="pk-fact-val">
                        {behaviour?.sameDayRate != null
                          ? pct(behaviour.sameDayRate)
                          : '—'}
                      </span>
                      <p className="pk-fact-note">
                        {behaviour?.sameDayRate != null
                          ? `Out of ${behaviour.sameDaySamples} completed jobs. The rest moved forward. Today uses this to judge what fits before it ends.`
                          : 'Needs at least two completed jobs to read.'}
                      </p>
                    </li>

                    <li className="pk-fact">
                      <span className="pk-fact-lbl">Work that moves on</span>
                      <span className="pk-fact-val">
                        {behaviour?.carryRate != null
                          ? pct(behaviour.carryRate)
                          : '—'}
                      </span>
                      <p className="pk-fact-note">
                        {behaviour?.carryHeavyLabels.length
                          ? `Highest for ${behaviour.carryHeavyLabels
                              .slice(0, 3)
                              .join(', ')}. Dokkit stops pushing that work into tight days.`
                          : 'No kind of work moves on often enough to change how a day is built.'}
                      </p>
                    </li>

                    <li className="pk-fact">
                      <span className="pk-fact-lbl">Time it takes to finish</span>
                      <span className="pk-fact-val">
                        {behaviour?.meanCompletionAgeDays != null
                          ? `${behaviour.meanCompletionAgeDays}d`
                          : '—'}
                      </span>
                      <p className="pk-fact-note">
                        From the day the task was written to the day it closed.
                        Dokkit reads age when it orders a day.
                      </p>
                    </li>

                    {usage ? (
                      <li className="pk-fact">
                        <span className="pk-fact-lbl">How you capture</span>
                        <span className="pk-fact-val">
                          {pct(usage.cameUpRate)}
                        </span>
                        <p className="pk-fact-note">
                          of finished work arrived on the day, not planned ahead.
                          {` ${pct(usage.estimatedRate)} had a typed estimate, ${pct(
                            usage.timerUsageRate
                          )} used the timer, ${pct(
                            usage.locatedRate
                          )} had a place.`}
                        </p>
                      </li>
                    ) : null}

                    {behaviour?.highVarianceLabels.length ? (
                      <li className="pk-fact">
                        <span className="pk-fact-lbl">Hard to predict</span>
                        <span className="pk-fact-val">
                          {behaviour.highVarianceLabels.length}
                        </span>
                        <p className="pk-fact-note">
                          {behaviour.highVarianceLabels.slice(0, 4).join(', ')} —
                          the time changes a lot here, so Dokkit keeps the range
                          wide instead of guessing one number.
                        </p>
                      </li>
                    ) : null}
                  </ul>
                )}
              </section>
            </main>

            <aside className="pk-aside">
              <div className="pk-panel pk-panel-state">
                <h2 className="pk-panel-title">Model state</h2>
                <div className="pk-state-hero">
                  <strong>
                    {MODEL_MATURITY_LABELS[runtime.personalModel?.state.maturity ?? 'cold'] ?? 'Learning'}
                  </strong>
                  <span>
                    {LEARNING_PHASE_LABELS[runtime.personalModel?.state.learningPhase ?? 'prior'] ?? 'Starting out'}
                  </span>
                </div>
                <dl className="pk-state">
                  <div>
                    <dt>Jobs read</dt>
                    <dd>{runtime.history.length}</dd>
                  </div>
                  <div>
                    <dt>Low-time floor</dt>
                    <dd>{fmtMins(calibration.softFloorMins)}</dd>
                  </div>
                  <div>
                    <dt>History weight</dt>
                    <dd>{calibration.blendScale.toFixed(2)}×</dd>
                  </div>
                </dl>
                <p className="pk-panel-note">
                  {calibration.explain ??
                    'History weight moves off 1.00× only after enough closed estimates.'}
                </p>
              </div>

              <div className="pk-panel">
                <h2 className="pk-panel-title">Where this is used</h2>
                <ul className="pk-plain-list">
                  <li>Capture: the time offered when you type a task.</li>
                  <li>Today: how much work fits and what carries.</li>
                  <li>Fit: which jobs belong in the day.</li>
                </ul>
              </div>

              <div className="pk-panel">
                <h2 className="pk-panel-title">What it does not know</h2>
                {beliefs.length === 0 ? (
                  <p className="pk-panel-note">
                    No kind of work has enough timed runs yet.
                  </p>
                ) : lowConfidenceKinds > 0 ? (
                  <p className="pk-panel-note">
                    {lowConfidenceKinds} kind
                    {lowConfidenceKinds === 1 ? ' of work has' : 's of work have'}{' '}
                    fewer than three timed runs. Dokkit keeps those loose.
                  </p>
                ) : (
                  <p className="pk-panel-note">
                    Every kind of work here has at least three timed runs.
                  </p>
                )}
                <p className="pk-panel-note">
                  {ledger.pairs.length < 5
                    ? `Only ${ledger.pairs.length} estimate${ledger.pairs.length === 1 ? '' : 's'} closed so far. Accuracy gets firmer with each one.`
                    : 'Accuracy rests on real completions, not on guesses about your habits.'}
                </p>
              </div>
            </aside>
          </div>
        </div>
      )}
    </div>
  );
}
