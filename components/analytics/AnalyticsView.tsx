'use client';

import { useMemo, useState, type CSSProperties } from 'react';
import PatternsView from '@/components/patterns/PatternsView';
import WorkHabitsReport from '@/components/analytics/WorkHabitsReport';
import { computeWorkHabitReport } from '@/lib/analytics/workHabits';
import {
  computeAnalytics,
  type AnalyticsBucket,
  type AnalyticsJob,
  type AnalyticsMeeting,
  type AnalyticsPrediction,
  type AnalyticsRange,
  type AnalyticsTask,
  type BreakdownDimension,
  type BreakdownRow,
  type TaskRef,
} from '@/lib/analytics/computeAnalytics';
import type {
  GeneratePatternsResult,
  PatternActionRow,
  PatternCard,
} from '@/lib/patterns/generatePatterns';

export type AnalyticsViewProps = {
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  doneTasks: AnalyticsTask[];
  openTasks: AnalyticsTask[];
  meetings: AnalyticsMeeting[];
  jobs: AnalyticsJob[];
  predictions: AnalyticsPrediction[];
  now: string;
  timeZone: string | null;
  patternsResult: GeneratePatternsResult;
  busyKey: string | null;
  actionError: string | null;
  onApply: (card: PatternCard) => void;
  onDismiss: (card: PatternCard) => void;
  onUndo: (action: PatternActionRow) => void;
};

type Drill = {
  card: string;
  key: string;
  title: string;
  subtitle: string;
  tasks: TaskRef[];
};

const RANGES: Array<{ value: AnalyticsRange; label: string }> = [
  { value: 30, label: '30 days' },
  { value: 90, label: '90 days' },
  { value: 365, label: '12 months' },
];

const DIMENSIONS: Array<{ value: BreakdownDimension; label: string }> = [
  { value: 'kind', label: 'Kind of work' },
  { value: 'place', label: 'Place' },
  { value: 'client', label: 'Client' },
  { value: 'job', label: 'Job' },
];

function fmtDur(mins: number | null | undefined): string {
  if (mins == null || !Number.isFinite(mins) || mins <= 0) return '0m';
  if (mins < 60) return `${Math.round(mins)}m`;
  const h = Math.floor(mins / 60);
  const rest = Math.round(mins % 60);
  if (rest === 0) return `${h}h`;
  if (rest >= 55) return `${h + 1}h`;
  return `${h}h ${rest}m`;
}

function fmtDays(days: number | null | undefined): string {
  if (days == null || !Number.isFinite(days)) return '0 days';
  const rounded = Math.abs(days - Math.round(days)) < 0.05 ? Math.round(days) : Math.round(days * 10) / 10;
  return `${rounded} ${rounded === 1 ? 'day' : 'days'}`;
}

function fmtRatio(ratio: number | null | undefined): string {
  if (ratio == null || !Number.isFinite(ratio)) return '';
  return `${Math.round(ratio * 10) / 10}x`;
}

function taskCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'task' : 'tasks'}`;
}

function rateLabel(value: number, total: number): string {
  if (total > 0 && value === 0) return '<0.1';
  return String(value);
}

function dedupeTasks(tasks: TaskRef[]): TaskRef[] {
  const seen = new Set<string>();
  const result: TaskRef[] = [];
  for (const task of tasks) {
    if (seen.has(task.id)) continue;
    seen.add(task.id);
    result.push(task);
  }
  return result;
}

function Drilldown({ drill, onClose }: { drill: Drill; onClose: () => void }) {
  const shown = drill.tasks.slice(0, 50);
  return (
    <div className="an-drill" role="region" aria-label={`Tasks: ${drill.title}`}>
      <div className="an-drill-head">
        <div className="an-drill-titles">
          <p className="an-drill-title">{drill.title}</p>
          <p className="an-drill-sub">
            {taskCountLabel(drill.tasks.length)}
            {drill.subtitle ? ` · ${drill.subtitle}` : ''}
          </p>
        </div>
        <button type="button" className="an-close" onClick={onClose}>
          Close
        </button>
      </div>
      {drill.tasks.length === 0 ? (
        <p className="an-plain">No tasks in this slice.</p>
      ) : (
        <ul className="an-drill-list">
          {shown.map((task) => (
            <li key={task.id}>
              <span className="an-drill-text">{task.text}</span>
              <span className="an-drill-meta">
                {[task.dateLabel, task.meta].filter(Boolean).join(' · ')}
              </span>
            </li>
          ))}
        </ul>
      )}
      {drill.tasks.length > shown.length ? (
        <p className="an-drill-more">
          Showing first {shown.length} of {drill.tasks.length}. Narrow the filter to see fewer.
        </p>
      ) : null}
    </div>
  );
}

function BucketChart({
  buckets,
  max,
  card,
  drill,
  onPick,
  unitLabel,
}: {
  buckets: AnalyticsBucket[];
  max: number;
  card: string;
  drill: Drill | null;
  onPick: (drill: Drill) => void;
  unitLabel: string;
}) {
  const pick = (bucket: AnalyticsBucket) => {
    onPick({
      card,
      key: `bucket:${bucket.key}`,
      title: `${unitLabel} · ${bucket.fullLabel}`,
      subtitle: bucket.tasks.length ? '' : 'No tasks in this bucket',
      tasks: bucket.tasks,
    });
  };
  return (
    <>
      <div className="an-vchart-wrap an-vchart-only-wide">
        <div
          className="an-vchart"
          style={{ '--an-cols': buckets.length } as CSSProperties}
          role="group"
          aria-label={unitLabel}
        >
          {buckets.map((bucket) => {
            const active = drill?.card === card && drill.key === `bucket:${bucket.key}`;
            const height = max > 0 && bucket.count > 0 ? Math.max(4, Math.round((bucket.count / max) * 100)) : 0;
            return (
              <button
                key={bucket.key}
                type="button"
                className={active ? 'an-vbar-btn is-active' : 'an-vbar-btn'}
                aria-label={`${bucket.fullLabel}: ${taskCountLabel(bucket.count)}`}
                aria-pressed={active}
                onClick={() => pick(bucket)}
              >
                <span className="an-vbar-value">{bucket.count > 0 ? bucket.count : ''}</span>
                <span className="an-vbar-track">
                  <span className="an-vbar-fill" style={{ height: `${height}%` }} />
                </span>
                <span className="an-vbar-label">{bucket.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="an-hchart an-hchart-only-narrow" role="group" aria-label={unitLabel}>
        {buckets.map((bucket) => {
          const active = drill?.card === card && drill.key === `bucket:${bucket.key}`;
          const width = max > 0 && bucket.count > 0 ? Math.max(3, Math.round((bucket.count / max) * 100)) : 0;
          return (
            <button
              key={bucket.key}
              type="button"
              className={active ? 'an-hrow is-active' : 'an-hrow'}
              aria-label={`${bucket.fullLabel}: ${taskCountLabel(bucket.count)}`}
              aria-pressed={active}
              onClick={() => pick(bucket)}
            >
              <span className="an-hrow-label">{bucket.label}</span>
              <span className="an-hrow-track">
                <span className="an-hrow-fill" style={{ width: `${width}%` }} />
              </span>
              <span className="an-hrow-value">{bucket.count}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}

function BreakdownSub({ row }: { row: BreakdownRow }) {
  if (row.measuredCount === 0 || row.medianMeasuredMins == null || row.medianEstimateMins == null) {
    return <span className="an-brow-sub">No real minutes recorded</span>;
  }
  const source = row.measuredSource === 'prediction' ? 'timed predictions' : 'timed tasks';
  const compare = `median ${fmtDur(row.medianMeasuredMins)} vs ${fmtDur(row.medianEstimateMins)} planned`;
  if (row.overrun) {
    return (
      <span className="an-brow-sub">
        <span className="an-badge">Runs over</span> {compare} ({fmtRatio(row.overrunRatio)}, {row.measuredCount} {source})
      </span>
    );
  }
  return (
    <span className="an-brow-sub">
      {compare} ({row.measuredCount} {source})
    </span>
  );
}

export default function AnalyticsView({
  loading,
  error,
  onRetry,
  doneTasks,
  openTasks,
  meetings,
  jobs,
  predictions,
  now,
  timeZone,
  patternsResult,
  busyKey,
  actionError,
  onApply,
  onDismiss,
  onUndo,
}: AnalyticsViewProps) {
  const [range, setRange] = useState<AnalyticsRange>(30);
  const [dimension, setDimension] = useState<BreakdownDimension>('kind');
  const [kindFilter, setKindFilter] = useState<string>('');
  const [chartMode, setChartMode] = useState<'weekly' | 'monthly'>('weekly');
  const [drill, setDrill] = useState<Drill | null>(null);

  const data = useMemo(
    () =>
      computeAnalytics({
        doneTasks,
        openTasks,
        meetings,
        jobs,
        predictions,
        now,
        timeZone,
        rangeDays: range,
        kindFilter: kindFilter || null,
      }),
    [doneTasks, openTasks, meetings, jobs, predictions, now, timeZone, range, kindFilter]
  );

  const habitReport = useMemo(
    () =>
      computeWorkHabitReport({
        doneTasks,
        openTasks,
        meetings,
        predictions,
        now,
        timeZone,
        rangeDays: range,
      }),
    [doneTasks, openTasks, meetings, predictions, now, timeZone, range]
  );

  if (error) {
    return (
      <button type="button" className="recalc-error" onClick={onRetry} disabled={loading}>
        {error}
      </button>
    );
  }

  if (loading) {
    return (
      <div className="pk-loading" aria-busy="true">
        <div className="pk-skel tall" />
        <div className="pk-skel" />
        <div className="pk-skel short" />
      </div>
    );
  }

  const activeDrill = drill?.card ?? null;
  const showDrill = (next: Drill) => {
    setDrill((current) =>
      current && current.card === next.card && current.key === next.key ? null : next
    );
  };
  const clearDrill = () => setDrill(null);
  const drillFor = (card: string) => (activeDrill === card && drill ? drill : null);

  const doneAllRefs = dedupeTasks(
    data.completed.weeklyBuckets.flatMap((bucket) => bucket.tasks)
  );
  const meetingAllRefs = dedupeTasks(
    data.meetings.weekdays.flatMap((row) => row.meetings)
  );
  const doneBuckets = chartMode === 'weekly' ? data.completed.weeklyBuckets : data.completed.monthlyBuckets;
  const doneMax = Math.max(0, ...doneBuckets.map((bucket) => bucket.count));

  const breakdownRows = data.time.breakdown[dimension];
  const breakdownMax = Math.max(0, ...breakdownRows.map((row) => row.plannedMins));
  const breakdownFallbackMax = Math.max(0, ...breakdownRows.map((row) => row.count));
  const dimensionInsight = data.time.insightByDimension[dimension];
  const dimensionCoverage = data.time.coverageByDimension[dimension];

  const weekdayMax = Math.max(0, ...data.when.weekdays.map((row) => row.count));
  const meetingMax = Math.max(0, ...data.meetings.weekdays.map((row) => row.mins));
  const openAgeMax = Math.max(0, ...data.open.ageBuckets.map((bucket) => bucket.count));

  const onRange = (next: AnalyticsRange) => {
    setRange(next);
    setDrill(null);
  };
  const onDimension = (next: BreakdownDimension) => {
    setDimension(next);
    setDrill(null);
  };
  const onKindFilter = (next: string) => {
    setKindFilter(next);
    setDrill(null);
  };

  const onTimeText = data.onTime.onTimePct != null ? `${data.onTime.onTimePct}%` : '—';
  const slippedText = data.onTime.slippedPct != null ? `${data.onTime.slippedPct}%` : '—';

  return (
    <div className="pk-body an-body">
      <div className="an-toolbar">
        <div className="an-range" role="group" aria-label="Time range">
          {RANGES.map((option) => (
            <button
              key={option.value}
              type="button"
              className={range === option.value ? 'an-chip is-active' : 'an-chip'}
              aria-pressed={range === option.value}
              onClick={() => onRange(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
        <p className="an-coverage">
          Based on {data.coverage.doneLoaded} finished {data.coverage.doneLoaded === 1 ? 'task' : 'tasks'},{' '}
          {data.coverage.openLoaded} open {data.coverage.openLoaded === 1 ? 'task' : 'tasks'} and{' '}
          {data.coverage.meetingsInRange} {data.coverage.meetingsInRange === 1 ? 'meeting' : 'meetings'} ·{' '}
          {data.rangeLabel}
        </p>
      </div>

      <div className="an-grid">
        {/* ── Work completed ─────────────────────────────────────── */}
        <section className="an-card an-card--wide" aria-labelledby="an-done-title" style={{ animationDelay: '0ms' }}>
          <div className="an-card-head">
            <div>
              <p className="an-kicker">Completed work</p>
              <h2 id="an-done-title" className="an-card-title">
                Work completed
              </h2>
            </div>
            <div className="an-toggle" role="group" aria-label="Chart grouping">
              <button
                type="button"
                className={chartMode === 'weekly' ? 'an-chip is-active' : 'an-chip'}
                aria-pressed={chartMode === 'weekly'}
                onClick={() => setChartMode('weekly')}
              >
                By week
              </button>
              <button
                type="button"
                className={chartMode === 'monthly' ? 'an-chip is-active' : 'an-chip'}
                aria-pressed={chartMode === 'monthly'}
                onClick={() => setChartMode('monthly')}
              >
                By month
              </button>
            </div>
          </div>

          <div className="an-stats">
            <button
              type="button"
              className="an-stat an-stat-btn"
              aria-label={`Show ${data.completed.total} finished tasks in the last ${data.rangeName}`}
              onClick={() =>
                showDrill({
                  card: 'done',
                  key: 'done:all',
                  title: `Finished tasks · ${data.rangeLabel}`,
                  subtitle: `Last ${data.rangeName}`,
                  tasks: doneAllRefs,
                })
              }
            >
              <span className="an-stat-value">{data.completed.total}</span>
              <span className="an-stat-label">finished · {data.rangeName}</span>
            </button>
            <div className="an-stat">
              <span className="an-stat-value">{data.completed.thisMonth}</span>
              <span className="an-stat-label">this month so far</span>
            </div>
            <div className="an-stat">
              <span className="an-stat-value">{data.completed.lastMonth}</span>
              <span className="an-stat-label">last month</span>
            </div>
            <div className="an-stat">
              <span className="an-stat-value">{rateLabel(data.completed.weeklyAverage, data.completed.total)}</span>
              <span className="an-stat-label">average per week</span>
            </div>
            <div className="an-stat">
              <span className="an-stat-value">{rateLabel(data.completed.monthlyAverage, data.completed.total)}</span>
              <span className="an-stat-label">average per month</span>
            </div>
          </div>

          <p className="an-insight">{data.completed.insight}</p>

          {data.completed.chartReady ? (
            <div className="an-chart-block">
              <div className="an-chart-caption">
                <span>{chartMode === 'weekly' ? 'Finished tasks per week' : 'Finished tasks per month'}</span>
                <span>
                  {doneBuckets.filter((bucket) => bucket.count > 0).length} active {chartMode === 'weekly' ? 'weeks' : 'months'}
                </span>
              </div>
              <BucketChart
                buckets={doneBuckets}
                max={doneMax}
                card="done"
                drill={drillFor('done')}
                onPick={showDrill}
                unitLabel="Finished tasks"
              />
            </div>
          ) : (
            <p className="an-plain">
              {data.completed.total === 0
                ? `No finished tasks in the last ${data.rangeName}.`
                : `${taskCountLabel(data.completed.total)} in the last ${data.rangeName}. Not enough weeks yet for a trend chart.`}
            </p>
          )}

          {activeDrill === 'done' && drill ? <Drilldown drill={drill} onClose={clearDrill} /> : null}
        </section>

        {/* ── On time vs slipped ─────────────────────────────────── */}
        <section className="an-card an-card--half" aria-labelledby="an-time-title" style={{ animationDelay: '45ms' }}>
          <div className="an-card-head">
            <div>
              <p className="an-kicker">Planned day</p>
              <h2 id="an-time-title" className="an-card-title">
                On time vs slipped
              </h2>
            </div>
          </div>

          <div className="an-stats">
            <button
              type="button"
              className="an-stat an-stat-btn"
              aria-label={`Show ${data.onTime.onTimeCount} tasks finished on time or early`}
              onClick={() =>
                showDrill({
                  card: 'onTime',
                  key: 'onTime:on',
                  title: 'Finished on time or early',
                  subtitle: data.rangeLabel,
                  tasks: data.onTime.onTimeTasks,
                })
              }
            >
              <span className="an-stat-value">{onTimeText}</span>
              <span className="an-stat-label">on time · {data.onTime.onTimeCount}</span>
            </button>
            <button
              type="button"
              className="an-stat an-stat-btn"
              aria-label={`Show ${data.onTime.slippedCount} tasks that slipped to another day`}
              onClick={() =>
                showDrill({
                  card: 'onTime',
                  key: 'onTime:slip',
                  title: 'Slipped to another day',
                  subtitle: data.rangeLabel,
                  tasks: data.onTime.slippedTasks,
                })
              }
            >
              <span className="an-stat-value">{slippedText}</span>
              <span className="an-stat-label">slipped · {data.onTime.slippedCount}</span>
            </button>
            <div className="an-stat">
              <span className="an-stat-value">
                {data.onTime.medianSlipDays != null ? fmtDays(data.onTime.medianSlipDays) : '—'}
              </span>
              <span className="an-stat-label">typical slip</span>
            </div>
            <div className="an-stat">
              <span className="an-stat-value">
                {data.onTime.maxSlipDays != null ? fmtDays(data.onTime.maxSlipDays) : '—'}
              </span>
              <span className="an-stat-label">worst slip</span>
            </div>
          </div>

          <p className="an-insight">{data.onTime.insight}</p>

          {data.onTime.plannedCount > 0 ? (
            <div className="an-split-block">
              <div className="an-split" role="group" aria-label="On time and slipped split">
                {data.onTime.onTimeCount > 0 ? (
                  <button
                    type="button"
                    className={
                      drill?.card === 'onTime' && drill.key === 'onTime:on'
                        ? 'an-split-seg an-split-on is-active'
                        : 'an-split-seg an-split-on'
                    }
                    style={{ flexGrow: data.onTime.onTimeCount }}
                    aria-label={`On time: ${taskCountLabel(data.onTime.onTimeCount)}`}
                    aria-pressed={drill?.card === 'onTime' && drill.key === 'onTime:on'}
                    onClick={() =>
                      showDrill({
                        card: 'onTime',
                        key: 'onTime:on',
                        title: 'Finished on time or early',
                        subtitle: data.rangeLabel,
                        tasks: data.onTime.onTimeTasks,
                      })
                    }
                  >
                    {data.onTime.onTimeCount}
                  </button>
                ) : null}
                {data.onTime.slippedCount > 0 ? (
                  <button
                    type="button"
                    className={
                      drill?.card === 'onTime' && drill.key === 'onTime:slip'
                        ? 'an-split-seg an-split-slip is-active'
                        : 'an-split-seg an-split-slip'
                    }
                    style={{ flexGrow: data.onTime.slippedCount }}
                    aria-label={`Slipped: ${taskCountLabel(data.onTime.slippedCount)}`}
                    aria-pressed={drill?.card === 'onTime' && drill.key === 'onTime:slip'}
                    onClick={() =>
                      showDrill({
                        card: 'onTime',
                        key: 'onTime:slip',
                        title: 'Slipped to another day',
                        subtitle: data.rangeLabel,
                        tasks: data.onTime.slippedTasks,
                      })
                    }
                  >
                    {data.onTime.slippedCount}
                  </button>
                ) : null}
              </div>
              <div className="an-legend">
                <span className="an-legend-item">
                  <span className="an-dot an-dot-on" /> On time {data.onTime.onTimeCount}
                </span>
                <span className="an-legend-item">
                  <span className="an-dot an-dot-slip" /> Slipped {data.onTime.slippedCount}
                </span>
                {data.onTime.untrackedCount > 0 ? (
                  <span className="an-legend-item an-legend-muted">
                    No planned day {data.onTime.untrackedCount}
                  </span>
                ) : null}
              </div>
              {data.onTime.slippedOver3Days > 0 ? (
                <p className="an-micro">
                  {data.onTime.slippedOver3Days} slipped more than 3 days.
                </p>
              ) : null}
            </div>
          ) : (
            <p className="an-plain">No planned-day history in this range yet.</p>
          )}

          {activeDrill === 'onTime' && drill ? <Drilldown drill={drill} onClose={clearDrill} /> : null}
        </section>

        {/* ── When you work ──────────────────────────────────────── */}
        <section className="an-card an-card--half" aria-labelledby="an-when-title" style={{ animationDelay: '90ms' }}>
          <div className="an-card-head">
            <div>
              <p className="an-kicker">Rhythm</p>
              <h2 id="an-when-title" className="an-card-title">
                When you work
              </h2>
            </div>
          </div>

          <div className="an-stats">
            <div className="an-stat">
              <span className="an-stat-value">
                {data.when.byTenAmPct != null ? `${data.when.byTenAmPct}%` : '—'}
              </span>
              <span className="an-stat-label">finished by 10am</span>
            </div>
            <div className="an-stat">
              <span className="an-stat-value">{data.when.medianFinishLabel ?? '—'}</span>
              <span className="an-stat-label">median finish time</span>
            </div>
            <div className="an-stat">
              <span className="an-stat-value">{data.when.busiestWeekday?.label ?? '—'}</span>
              <span className="an-stat-label">busiest day</span>
            </div>
            <div className="an-stat">
              <span className="an-stat-value">{data.when.busiestHour?.label ?? '—'}</span>
              <span className="an-stat-label">busiest finish hour</span>
            </div>
          </div>

          <p className="an-insight">{data.when.insight}</p>

          {data.when.chartReady ? (
            <div className="an-chart-block">
              <div className="an-chart-caption">
                <span>Finished tasks by weekday</span>
                <span>Average per week shown in labels</span>
              </div>
              <div className="an-vchart an-vchart--days" role="group" aria-label="Finished tasks by weekday">
                {data.when.weekdays.map((row) => {
                  const active = drill?.card === 'when' && drill.key === `when:day:${row.weekday}`;
                  const height = weekdayMax > 0 && row.count > 0 ? Math.max(4, Math.round((row.count / weekdayMax) * 100)) : 0;
                  return (
                    <button
                      key={row.weekday}
                      type="button"
                      className={active ? 'an-vbar-btn is-active' : 'an-vbar-btn'}
                      aria-label={`${row.name}: ${taskCountLabel(row.count)}, ${row.perWeek} a week`}
                      aria-pressed={active}
                      onClick={() =>
                        showDrill({
                          card: 'when',
                          key: `when:day:${row.weekday}`,
                          title: `Finished on ${row.name}`,
                          subtitle: data.rangeLabel,
                          tasks: row.tasks,
                        })
                      }
                    >
                      <span className="an-vbar-value">{row.count > 0 ? row.count : ''}</span>
                      <span className="an-vbar-track">
                        <span className="an-vbar-fill" style={{ height: `${height}%` }} />
                      </span>
                      <span className="an-vbar-label">{row.label}</span>
                      <span className="an-vbar-sub">{row.perWeek}/wk</span>
                    </button>
                  );
                })}
              </div>
              <div className="an-periods" role="group" aria-label="Time of day finished">
                {data.when.periods.map((period) => {
                  const active = drill?.card === 'when' && drill.key === `when:period:${period.key}`;
                  return (
                    <button
                      key={period.key}
                      type="button"
                      className={active ? 'an-period is-active' : 'an-period'}
                      aria-label={`${period.label}: ${taskCountLabel(period.count)}, ${period.sharePct}%`}
                      aria-pressed={active}
                      onClick={() =>
                        showDrill({
                          card: 'when',
                          key: `when:period:${period.key}`,
                          title: period.label,
                          subtitle: data.rangeLabel,
                          tasks: period.tasks,
                        })
                      }
                    >
                      <span className="an-period-name">{period.label}</span>
                      <span className="an-period-value">
                        {period.count} · {period.sharePct}%
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <>
              <p className="an-plain">
                {data.when.weekdays.reduce((sum, row) => sum + row.count, 0) === 0
                  ? `No finished tasks in the last ${data.rangeName}.`
                  : `${taskCountLabel(data.when.weekdays.reduce((sum, row) => sum + row.count, 0))} finished in the last ${data.rangeName}. Not enough spread across days for a weekday chart.`}
              </p>
              {data.when.busiestWeekday ? (
                <div className="an-periods" role="group" aria-label="Busiest weekday">
                  <button
                    type="button"
                    className="an-period"
                    onClick={() =>
                      showDrill({
                        card: 'when',
                        key: `when:day:${data.when.busiestWeekday!.weekday}`,
                        title: `Finished on ${data.when.busiestWeekday!.name}`,
                        subtitle: data.rangeLabel,
                        tasks: data.when.busiestWeekday!.tasks,
                      })
                    }
                  >
                    <span className="an-period-name">{data.when.busiestWeekday.name}</span>
                    <span className="an-period-value">{taskCountLabel(data.when.busiestWeekday.count)}</span>
                  </button>
                </div>
              ) : null}
            </>
          )}

          {activeDrill === 'when' && drill ? <Drilldown drill={drill} onClose={clearDrill} /> : null}
        </section>

        {/* ── Where time goes ────────────────────────────────────── */}
        <section className="an-card an-card--wide" aria-labelledby="an-where-title" style={{ animationDelay: '135ms' }}>
          <div className="an-card-head">
            <div>
              <p className="an-kicker">Time and estimates</p>
              <h2 id="an-where-title" className="an-card-title">
                Where your time goes
              </h2>
            </div>
            <p className="an-card-side">
              {data.time.estimatedTasks} of {data.time.filteredTasks} filtered{' '}
              {data.time.filteredTasks === 1 ? 'task has' : 'tasks have'} estimates · {data.time.measuredTasks}{' '}
              {data.time.measuredTasks === 1 ? 'has' : 'have'} real minutes
            </p>
          </div>

          <div className="an-controls">
            <div className="an-tabs" role="group" aria-label="Break down by">
              {DIMENSIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={dimension === option.value ? 'an-chip is-active' : 'an-chip'}
                  aria-pressed={dimension === option.value}
                  onClick={() => onDimension(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <label className="an-select-wrap" htmlFor="an-kind-filter">
              <span className="an-select-label">Kind of work</span>
              <select
                id="an-kind-filter"
                className="an-select"
                value={data.time.kindFilter ?? ''}
                onChange={(event) => onKindFilter(event.target.value)}
              >
                <option value="">All kinds of work</option>
                {data.time.kindOptions.map((option) => (
                  <option key={option.key} value={option.key}>
                    {option.label} ({option.count})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="an-stats">
            <div className="an-stat">
              <span className="an-stat-value">{fmtDur(data.time.totalPlannedMins)}</span>
              <span className="an-stat-label">planned time · {taskCountLabel(data.time.filteredTasks)}</span>
            </div>
            <div className="an-stat">
              <span className="an-stat-value">{fmtDur(data.time.totalMeasuredMins)}</span>
              <span className="an-stat-label">real measured time · {data.time.measuredTasks} timed</span>
            </div>
            <div className="an-stat">
              <span className="an-stat-value">{breakdownRows.length}</span>
              <span className="an-stat-label">
                {DIMENSIONS.find((item) => item.value === dimension)?.label.toLowerCase()}{' '}
                {breakdownRows.length === 1 ? 'group' : 'groups'}
              </span>
            </div>
          </div>

          <p className="an-insight">{dimensionInsight}</p>

          {breakdownRows.length > 0 ? (
            <div className="an-chart-block">
              <div className="an-chart-caption">
                <span>
                  Planned time by {DIMENSIONS.find((item) => item.value === dimension)?.label.toLowerCase()}
                </span>
                <span>
                  {dimensionCoverage.included} of {taskCountLabel(data.time.filteredTasks)} linked
                  {dimensionCoverage.withoutLabel > 0
                    ? ` · ${dimensionCoverage.withoutLabel} without a ${dimension === 'kind' ? 'group' : dimension}`
                    : ''}
                </span>
              </div>
              <div className="an-brow-list" role="group" aria-label={`Planned time by ${dimension}`}>
                {breakdownRows.slice(0, 8).map((row) => {
                  const active = drill?.card === 'where' && drill.key === `where:${dimension}:${row.key}`;
                  const metric = row.plannedMins > 0 ? row.plannedMins : row.count;
                  const maxMetric = row.plannedMins > 0 ? breakdownMax : breakdownFallbackMax;
                  const width = maxMetric > 0 ? Math.max(3, Math.round((metric / maxMetric) * 100)) : 0;
                  return (
                    <button
                      key={row.key}
                      type="button"
                      className={active ? 'an-brow is-active' : 'an-brow'}
                      aria-label={`${row.label}: ${taskCountLabel(row.count)}, ${fmtDur(row.plannedMins)} planned`}
                      aria-pressed={active}
                      onClick={() =>
                        showDrill({
                          card: 'where',
                          key: `where:${dimension}:${row.key}`,
                          title: `${row.label} · ${DIMENSIONS.find((item) => item.value === dimension)?.label.toLowerCase()}`,
                          subtitle: `${data.rangeLabel}${data.time.kindFilterLabel ? ` · kind: ${data.time.kindFilterLabel}` : ''}`,
                          tasks: row.tasks,
                        })
                      }
                    >
                      <span className="an-brow-top">
                        <span className="an-brow-label">{row.label}</span>
                        <span className="an-brow-value">
                          {fmtDur(row.plannedMins)} planned · {row.count}
                        </span>
                      </span>
                      <span className="an-brow-track">
                        <span className="an-brow-fill" style={{ width: `${width}%` }} />
                      </span>
                      <BreakdownSub row={row} />
                    </button>
                  );
                })}
              </div>
              {breakdownRows.length > 8 ? (
                <p className="an-micro">
                  Showing top 8 of {breakdownRows.length}. Use the kind filter to narrow the list.
                </p>
              ) : null}
              <p className="an-micro">
                Planned time sums task estimates. Real time uses timer or clock minutes where recorded; most finished
                tasks are untimed, so estimates stay the main measure.
              </p>
            </div>
          ) : (
            <p className="an-plain">
              {data.time.finishedTasks === 0
                ? `No finished tasks in the last ${data.rangeName}.`
                : `No finished tasks with a ${dimension === 'kind' ? 'kind' : dimension} in this slice.`}
            </p>
          )}

          {activeDrill === 'where' && drill ? <Drilldown drill={drill} onClose={clearDrill} /> : null}
        </section>

        {/* ── Open and ageing ────────────────────────────────────── */}
        <section className="an-card an-card--half" aria-labelledby="an-open-title" style={{ animationDelay: '180ms' }}>
          <div className="an-card-head">
            <div>
              <p className="an-kicker">Unfinished work</p>
              <h2 id="an-open-title" className="an-card-title">
                Open and ageing
              </h2>
            </div>
          </div>

          <div className="an-stats">
            <div className="an-stat">
              <span className="an-stat-value">{data.open.total}</span>
              <span className="an-stat-label">open tasks</span>
            </div>
            <button
              type="button"
              className="an-stat an-stat-btn"
              aria-label={`Show ${data.open.overdue} overdue tasks`}
              onClick={() =>
                showDrill({
                  card: 'open',
                  key: 'open:overdue',
                  title: 'Overdue open tasks',
                  subtitle: 'Past their due date',
                  tasks: data.open.overdueTasks,
                })
              }
            >
              <span className="an-stat-value">{data.open.overdue}</span>
              <span className="an-stat-label">overdue</span>
            </button>
            <button
              type="button"
              className="an-stat an-stat-btn"
              aria-label={`Show ${data.open.stuck} stuck tasks`}
              onClick={() =>
                showDrill({
                  card: 'open',
                  key: 'open:stuck',
                  title: 'Stuck open tasks',
                  subtitle: '30+ days old or 7+ days overdue',
                  tasks: data.open.stuckTasks,
                })
              }
            >
              <span className="an-stat-value">{data.open.stuck}</span>
              <span className="an-stat-label">stuck</span>
            </button>
            <div className="an-stat">
              <span className="an-stat-value">
                {data.open.medianAgeDays != null ? fmtDays(data.open.medianAgeDays) : '—'}
              </span>
              <span className="an-stat-label">median age</span>
            </div>
          </div>

          <p className="an-insight">{data.open.insight}</p>

          {data.open.total > 0 ? (
            <div className="an-chart-block">
              <div className="an-chart-caption">
                <span>Open tasks by age</span>
                <span>{data.open.pastPlanned} past planned day</span>
              </div>
              <div className="an-brow-list" role="group" aria-label="Open tasks by age">
                {data.open.ageBuckets.map((bucket) => {
                  const active = drill?.card === 'open' && drill.key === `open:bucket:${bucket.key}`;
                  const width = openAgeMax > 0 && bucket.count > 0 ? Math.max(3, Math.round((bucket.count / openAgeMax) * 100)) : 0;
                  return (
                    <button
                      key={bucket.key}
                      type="button"
                      className={active ? 'an-brow an-brow--age is-active' : 'an-brow an-brow--age'}
                      aria-label={`${bucket.label}: ${taskCountLabel(bucket.count)}`}
                      aria-pressed={active}
                      onClick={() =>
                        showDrill({
                          card: 'open',
                          key: `open:bucket:${bucket.key}`,
                          title: `Open tasks · ${bucket.label}`,
                          subtitle: 'Oldest first',
                          tasks: bucket.tasks,
                        })
                      }
                    >
                      <span className="an-brow-top">
                        <span className="an-brow-label">{bucket.label}</span>
                        <span className="an-brow-value">{bucket.count}</span>
                      </span>
                      <span className="an-brow-track">
                        <span className="an-brow-fill an-brow-fill--open" style={{ width: `${width}%` }} />
                      </span>
                    </button>
                  );
                })}
              </div>

              {data.open.oldest.length > 0 ? (
                <div className="an-oldest">
                  <p className="an-subhead">Oldest open tasks</p>
                  <ul className="an-oldest-list">
                    {data.open.oldest.slice(0, 5).map((task) => (
                      <li key={task.id}>
                        <span className="an-oldest-text">{task.text}</span>
                        <span className="an-oldest-meta">{[task.dateLabel, task.meta].filter(Boolean).join(' · ')}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="an-plain">No open tasks.</p>
          )}

          {activeDrill === 'open' && drill ? <Drilldown drill={drill} onClose={clearDrill} /> : null}
        </section>

        {/* ── Meetings load ──────────────────────────────────────── */}
        <section className="an-card an-card--half" aria-labelledby="an-meet-title" style={{ animationDelay: '225ms' }}>
          <div className="an-card-head">
            <div>
              <p className="an-kicker">Meetings</p>
              <h2 id="an-meet-title" className="an-card-title">
                Meetings load
              </h2>
            </div>
          </div>

          <div className="an-stats">
            <button
              type="button"
              className="an-stat an-stat-btn"
              aria-label={`Show ${data.meetings.count} meetings in the last ${data.rangeName}`}
              onClick={() =>
                showDrill({
                  card: 'meet',
                  key: 'meet:all',
                  title: `Meetings · ${data.rangeLabel}`,
                  subtitle: `Last ${data.rangeName}`,
                  tasks: meetingAllRefs,
                })
              }
            >
              <span className="an-stat-value">{fmtDur(data.meetings.totalMins)}</span>
              <span className="an-stat-label">in meetings · {data.meetings.count}</span>
            </button>
            <div className="an-stat">
              <span className="an-stat-value">
                {data.meetings.avgMins != null ? fmtDur(data.meetings.avgMins) : '—'}
              </span>
              <span className="an-stat-label">average length</span>
            </div>
            <div className="an-stat">
              <span className="an-stat-value">{data.meetings.busiestWeekday?.label ?? '—'}</span>
              <span className="an-stat-label">busiest day</span>
            </div>
            <div className="an-stat">
              <span className="an-stat-value">{data.meetings.topSlot?.label ?? '—'}</span>
              <span className="an-stat-label">top slot</span>
            </div>
          </div>

          <p className="an-insight">{data.meetings.insight}</p>

          {data.meetings.count > 0 && data.meetings.chartReady ? (
            <div className="an-chart-block">
              <div className="an-chart-caption">
                <span>Meeting time by weekday</span>
                <span>{fmtDur(data.meetings.totalMins)} total</span>
              </div>
              <div className="an-vchart an-vchart--days" role="group" aria-label="Meeting time by weekday">
                {data.meetings.weekdays.map((row) => {
                  const active = drill?.card === 'meet' && drill.key === `meet:day:${row.weekday}`;
                  const height = meetingMax > 0 && row.mins > 0 ? Math.max(4, Math.round((row.mins / meetingMax) * 100)) : 0;
                  return (
                    <button
                      key={row.weekday}
                      type="button"
                      className={active ? 'an-vbar-btn is-active' : 'an-vbar-btn'}
                      aria-label={`${row.name}: ${row.count} meetings, ${fmtDur(row.mins)}`}
                      aria-pressed={active}
                      onClick={() =>
                        showDrill({
                          card: 'meet',
                          key: `meet:day:${row.weekday}`,
                          title: `Meetings on ${row.name}`,
                          subtitle: data.rangeLabel,
                          tasks: row.meetings,
                        })
                      }
                    >
                      <span className="an-vbar-value">{row.mins > 0 ? fmtDur(row.mins) : ''}</span>
                      <span className="an-vbar-track">
                        <span className="an-vbar-fill an-vbar-fill--meet" style={{ height: `${height}%` }} />
                      </span>
                      <span className="an-vbar-label">{row.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : data.meetings.count > 0 ? (
            <p className="an-plain">
              {data.meetings.count} {data.meetings.count === 1 ? 'meeting' : 'meetings'} in the last {data.rangeName}
              {data.meetings.totalMins > 0 ? `, ${fmtDur(data.meetings.totalMins)} total.` : ' with no duration set.'}
            </p>
          ) : (
            <p className="an-plain">{`No meetings in the last ${data.rangeName}.`}</p>
          )}

          {data.meetings.slots.length > 0 ? (
            <div className="an-slots" role="group" aria-label="Regular meeting slots">
              <p className="an-subhead">Regular slots</p>
              {data.meetings.slots.slice(0, 3).map((slot) => {
                const active = drill?.card === 'meet' && drill.key === `meet:slot:${slot.key}`;
                return (
                  <button
                    key={slot.key}
                    type="button"
                    className={active ? 'an-slot is-active' : 'an-slot'}
                    aria-label={`${slot.label}: ${slot.count} meetings, ${fmtDur(slot.mins)}`}
                    aria-pressed={active}
                    onClick={() =>
                      showDrill({
                        card: 'meet',
                        key: `meet:slot:${slot.key}`,
                        title: `Meetings · ${slot.label}`,
                        subtitle: data.rangeLabel,
                        tasks: slot.meetings,
                      })
                    }
                  >
                    <span className="an-slot-label">{slot.label}</span>
                    <span className="an-slot-meta">
                      {slot.count} {slot.count === 1 ? 'meeting' : 'meetings'} · {fmtDur(slot.mins)}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}

          {activeDrill === 'meet' && drill ? <Drilldown drill={drill} onClose={clearDrill} /> : null}
        </section>
      </div>

      <WorkHabitsReport report={habitReport} />

      <PatternsView
        result={patternsResult}
        busyKey={busyKey}
        actionError={actionError}
        onApply={onApply}
        onDismiss={onDismiss}
        onUndo={onUndo}
      />
    </div>
  );
}
