'use client';

import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import type { PrimaryScreen } from '@/lib/speed/screenCache';

const LABELS: Record<PrimaryScreen, string> = {
  today: 'Loading today',
  jobs: 'Loading jobs',
  meetings: 'Loading meetings',
  travel: 'Loading travel',
};

/** Real screen shell plus the shared list skeleton while a route chunk loads. */
export default function PrimaryLoadingShell({
  surface,
  label,
}: {
  surface: PrimaryScreen;
  label?: string;
}) {
  return (
    <div
      className={`app-shell ${surface}-shell`}
      data-surface-loading={surface}
      aria-busy="true"
    >
      <InstrumentLoadingState label={label ?? LABELS[surface]} rows={6} />
    </div>
  );
}
