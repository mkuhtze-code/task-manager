'use client';

export type JobsInstrumentProps = {
  activeTodayCount: number;
  openCount: number;
  unstartedCount: number;
  doneCount: number;
  spotlightJobName: string | null;
  canCreate: boolean;
  loading?: boolean;
  onCreate: () => void;
};

/** Jobs is the field-work lens of the same Dokkit instrument system as Today. */
export function JobsInstrument(p: JobsInstrumentProps) {
  const total = p.openCount + p.doneCount;
  const signal = p.loading ? '—' : p.activeTodayCount > 0 ? p.activeTodayCount : p.openCount;
  const signalLabel = p.loading
    ? 'READING THE REGISTER'
    : p.activeTodayCount > 0
      ? 'JOBS WITH WORK TODAY'
      : p.openCount > 0
        ? 'OPEN JOBS'
        : 'NO OPEN WORK';
  const meta = p.loading
    ? 'Synchronising job and task records'
    : p.spotlightJobName
      ? 'Today’s field focus · ' + p.spotlightJobName
      : p.unstartedCount > 0
        ? p.unstartedCount + ' ready for a first task'
        : p.doneCount > 0
          ? p.doneCount + ' jobs completed'
          : 'Your work register is clear';

  return (
    <section
      className="jobs-instrument"
      aria-label="Jobs instrument"
      data-testid="jobs-instrument"
      data-surface-instrument="jobs"
      data-loading={p.loading ? 'true' : 'false'}
    >
      <div className="jobs-instrument__hero">
        <div className="jobs-instrument__identity">
          <p>WORK / FIELD</p>
          <h1>Jobs</h1>
          <span>Every job. Its work, place and progress.</span>
        </div>
        <div className="jobs-instrument__readout" aria-live="polite" data-testid="jobs-pulse">
          <span>{signalLabel}</span>
          <strong data-testid="jobs-pulse-value">{signal}</strong>
          <small>{meta}</small>
        </div>
      </div>
      <div className="jobs-instrument__lower">
        <div className="jobs-instrument__measures" aria-label="Job register summary">
          <div><strong>{p.loading ? '—' : p.openCount}</strong><span>OPEN</span></div>
          <div><strong>{p.loading ? '—' : p.activeTodayCount}</strong><span>ACTIVE TODAY</span></div>
          <div><strong>{p.loading ? '—' : p.doneCount}</strong><span>COMPLETE</span></div>
          <div><strong>{p.loading ? '—' : total}</strong><span>IN REGISTER</span></div>
        </div>
        {p.canCreate ? (
          <button type="button" className="btn-steel jobs-instrument__action gooey-add" onClick={p.onCreate} data-testid="jobs-create-primary">
            <span aria-hidden="true" className="gooey-plus">+</span> New job
          </button>
        ) : null}
      </div>
    </section>
  );
}
