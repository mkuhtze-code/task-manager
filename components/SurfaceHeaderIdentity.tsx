'use client';

import PageHeader, { type HeaderSurface } from '@/components/PageHeader';

/**
 * Shared stable identity layer for the Jobs, Meetings, and Travel surfaces.
 * Desktop headers use the same PageHeader frame as mobile so the dark ink
 * card, the blue line and the readout sit in the same place on every page.
 */
type SurfaceHeaderIdentityProps = {
  surface?: HeaderSurface;
  kicker: string;
  title: string;
  signal: string;
  meta?: string | null;
  attention?: boolean;
  clear?: boolean;
};

export default function SurfaceHeaderIdentity({
  surface = 'other',
  kicker,
  title,
  signal,
  meta = null,
  attention = false,
  clear = false,
}: SurfaceHeaderIdentityProps) {
  return (
    <PageHeader
      surface={surface}
      className="surface-header-orient surface-context-heading"
      ariaLabel={`${title}: ${attention ? 'attention' : clear ? 'clear' : 'status'}, ${signal}${meta ? `. ${meta}` : ''}`}
      eyebrow={kicker}
      title={title}
      readout={{
        label: attention ? 'Attention' : clear ? 'Clear' : 'Status',
        value: signal,
        meta,
        attention,
      }}
    />
  );
}
