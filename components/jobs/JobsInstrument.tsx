'use client';

import PageHeader from '@/components/PageHeader';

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

  const measures = p.loading
    ? '—'
    : {
        open: p.openCount,
        active: p.activeTodayCount,
        done: p.doneCount,
        total,
      };

  return (
    <PageHeader
      surface="jobs"
      className="jobs-instrument"
      ariaLabel="Jobs instrument"
      testId="jobs-instrument"
      data-surface-instrument="jobs"
      eyebrow="WORK / FIELD"
      title="Jobs"
      supporting={<span>Every job. Its work, place and progress.</span>}
      heroClassName="jobs-instrument__hero"
      identityClassName="jobs-instrument__identity"
      readoutClassName="jobs-instrument__readout"
      readout={{
        readoutTestId: 'jobs-pulse',
        label: signalLabel,
        value: signal,
        valueTestId: 'jobs-pulse-value',
        meta,
      }}
      statsClassName="jobs-instrument__measures"
      stats={[
        { label: 'OPEN', value: typeof measures === 'string' ? measures : measures.open },
        { label: 'ACTIVE TODAY', value: typeof measures === 'string' ? measures : measures.active },
        { label: 'COMPLETE', value: typeof measures === 'string' ? measures : measures.done },
        { label: 'IN REGISTER', value: typeof measures === 'string' ? measures : measures.total },
      ]}
      context="WORK REGISTER"
      commandClassName="jobs-instrument__lower"
      actions={
        p.canCreate ? (
          <button type="button" className="btn-steel jobs-instrument__action gooey-add" onClick={p.onCreate} data-testid="jobs-create-primary">
            <span aria-hidden="true" className="gooey-plus">+</span> New job
          </button>
        ) : null
      }
      data-loading={p.loading ? 'true' : 'false'}
    />
  );
}
