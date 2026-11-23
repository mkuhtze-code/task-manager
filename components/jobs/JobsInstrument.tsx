'use client';

export type JobsInstrumentProps = {
  activeTodayCount: number;
  openCount: number;
  attentionCount: number;
  doneCount: number;
  spotlightJobName: string | null;
  canCreate: boolean;
  onCreate: () => void;
};

/** Presentational Jobs orient region; values come from existing overview selectors. */
export function JobsInstrument(p: JobsInstrumentProps) {
  const signal = p.activeTodayCount > 0 ? p.activeTodayCount : p.openCount > 0 ? p.openCount : '—';
  const signalLabel = p.activeTodayCount > 0
    ? 'ACTIVE TODAY'
    : p.openCount > 0
      ? 'OPEN JOBS'
      : 'NO OPEN WORK';
  const meta = p.spotlightJobName
    ? 'Focus · ' + p.spotlightJobName
    : p.attentionCount > 0
      ? p.attentionCount + ' need attention'
      : p.doneCount + ' completed';

  return (
    <section className="ins-surface-instrument ins-jm-instrument ins-jm-instrument--jobs" aria-label="Jobs instrument" data-testid="jobs-instrument">
      <div className="ins-surface-instrument__identity ins-jm-instrument__identity">
        <div className="ins-surface-instrument__title ins-jm-instrument__title">
          <p className="ins-surface-instrument__eyebrow ins-jm-instrument__eyebrow">Work / Field</p>
          <h1>Jobs</h1>
        </div>
        <div className="ins-surface-instrument__metric ins-jm-instrument__pulse" aria-live="polite" data-testid="jobs-pulse">
          <span className="ins-jm-instrument__pulse-label">{signalLabel}</span>
          <strong className="ins-jm-instrument__signal" data-testid="jobs-pulse-value">{signal}</strong>
          <span className="ins-jm-instrument__meta">{meta}</span>
        </div>
      </div>
      {p.canCreate ? (
        <div className="ins-surface-instrument__primary ins-jm-instrument__primary">
          <button type="button" className="btn-steel ins-surface-instrument__action ins-jm-instrument__action" onClick={p.onCreate} data-testid="jobs-create-primary">
            <span aria-hidden="true">＋</span> New job
          </button>
        </div>
      ) : null}
    </section>
  );
}
