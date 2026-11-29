'use client';
import SurfaceInstrument from '@/components/instrument/SurfaceInstrument';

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

/** Jobs header adapter; all pulse values come from the existing Jobs overview selectors. */
export function JobsInstrument(p: JobsInstrumentProps) {
  const signal = p.loading ? '—' : p.activeTodayCount > 0 ? p.activeTodayCount : p.openCount > 0 ? p.openCount : '—';
  const signalLabel = p.loading
    ? 'LOADING WORK'
    : p.activeTodayCount > 0
      ? 'ACTIVE TODAY'
      : p.openCount > 0
        ? 'OPEN JOBS'
        : 'NO OPEN WORK';
  const meta = p.loading
    ? 'Reading the work register'
    : p.spotlightJobName
      ? 'Focus · ' + p.spotlightJobName
      : p.unstartedCount > 0
        ? p.unstartedCount + ' awaiting a first task'
        : p.doneCount > 0
          ? p.doneCount + ' completed'
          : p.openCount > 0
            ? 'No work scheduled today'
            : 'All work clear';

  return (
    <SurfaceInstrument
      surface="jobs"
      kicker="Work / Field"
      title="Jobs"
      signal={signal}
      signalLabel={signalLabel}
      meta={meta}
      primaryLabel="New job"
      primaryTestId="jobs-create-primary"
      signalTestId="jobs-pulse-value"
      readoutTestId="jobs-pulse"
      onPrimary={p.canCreate ? p.onCreate : undefined}
      testId="jobs-instrument"
    />
  );
}
