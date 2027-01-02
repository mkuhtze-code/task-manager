'use client';

import type { HabitConfidence, WorkHabitReport } from '@/lib/analytics/workHabits';

export type WorkHabitsReportProps = {
  report: WorkHabitReport;
};

const CONFIDENCE_LABEL: Record<HabitConfidence, string> = {
  low: 'Take it lightly',
  medium: 'A fair read',
  high: 'Solid read',
};

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/**
 * Work habits — a plain, friendly reading of the owner's own log.
 * Each card: a short point, the numbers behind it, a plain why, one thing to
 * try, and how sure the point is. Method notes sit behind a closed panel so
 * the report itself stays clean.
 */
export default function WorkHabitsReport({ report }: WorkHabitsReportProps) {
  const { coverage, findings, omitted, methods } = report;

  return (
    <section className="wh-section" aria-labelledby="wh-title">
      <div className="wh-head">
        <div>
          <p className="an-kicker">Work habits</p>
          <h2 id="wh-title" className="wh-title">
            How you work
          </h2>
        </div>
        <p className="wh-coverage">
          {plural(coverage.doneTasks, 'finished task')}, {plural(coverage.createdTasks, 'task')} added,{' '}
          {plural(coverage.openTasks, 'open task')} and {plural(coverage.meetings, 'meeting')} ·{' '}
          {coverage.activeDays} of {plural(coverage.daysInRange, 'day')} had entries · {report.rangeLabel}
        </p>
      </div>

      {findings.length === 0 ? (
        <p className="wh-empty">
          Too little data yet. Log a few more days of tasks and meetings and this report will fill in.
        </p>
      ) : (
        <div className="wh-list">
          {findings.map((finding) => (
            <article key={finding.id} className="wh-card" aria-label={finding.categoryLabel}>
              <div className="wh-card-top">
                <h3 className="wh-headline">{finding.headline}</h3>
                <span className={`wh-conf wh-conf--${finding.confidence}`}>
                  {CONFIDENCE_LABEL[finding.confidence]}
                </span>
              </div>

              <p className="wh-data">{finding.dataShows}</p>
              <p className="wh-why">{finding.researchSays}</p>
              <p className="wh-try">
                <span className="wh-try-label">Try this</span>{' '}
                {finding.tryThis}
              </p>
              <p className="wh-meta">{finding.confidenceReason}</p>
            </article>
          ))}
        </div>
      )}

      {omitted.length > 0 ? (
        <p className="wh-omitted">
          Too little data yet: {omitted.map((item) => item.label).join(', ')}.
        </p>
      ) : null}

      <details className="wh-help">
        <summary>How this is worked out</summary>
        <div className="wh-help-body">
          <h3 className="wh-help-title">How each measure is computed</h3>
          <dl className="wh-methods">
            {methods.map((method) => (
              <div key={method.key} className="wh-method">
                <dt>{method.title}</dt>
                <dd>{method.detail}</dd>
              </div>
            ))}
          </dl>
        </div>
      </details>
    </section>
  );
}
