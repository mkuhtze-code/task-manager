'use client';

import type { HabitConfidence, WorkHabitReport } from '@/lib/analytics/workHabits';

export type WorkHabitsReportProps = {
  report: WorkHabitReport;
};

const CONFIDENCE_LABEL: Record<HabitConfidence, string> = {
  low: 'Low confidence',
  medium: 'Medium confidence',
  high: 'High confidence',
};

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/**
 * Work habits — a compact, evidence-first reading of the owner's own log.
 * Each card: headline, the data behind it, the matching research, one thing
 * to try, and a confidence level. Methods and references sit behind a closed
 * details panel so the report itself stays clean.
 */
export default function WorkHabitsReport({ report }: WorkHabitsReportProps) {
  const { coverage, findings, omitted, references, methods } = report;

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

              <p className="wh-line">
                <span className="wh-label">Data</span>
                <span className="wh-text">{finding.dataShows}</span>
              </p>
              <p className="wh-line">
                <span className="wh-label">Research</span>
                <span className="wh-text">
                  {finding.researchSays} <span className="wh-cite">{finding.citation}.</span>
                </span>
              </p>
              <p className="wh-line wh-line--try">
                <span className="wh-label">Try</span>
                <span className="wh-text">{finding.tryThis}</span>
              </p>
              <p className="wh-meta">
                {finding.confidenceReason} {finding.categoryLabel}.
              </p>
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
        <summary>How this is worked out and references</summary>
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

          <h3 className="wh-help-title">References</h3>
          {references.length > 0 ? (
            <ul className="wh-refs">
              {references.map((reference) => (
                <li key={reference.key}>{reference.text}</li>
              ))}
            </ul>
          ) : (
            <p className="wh-refs-empty">References appear here once a finding cites them.</p>
          )}
        </div>
      </details>
    </section>
  );
}
