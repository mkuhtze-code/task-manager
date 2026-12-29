'use client';
import type { ReactNode } from 'react';
import Link from 'next/link';
import PageHeader from '@/components/PageHeader';

export type SurfaceInstrumentProps = {
  surface: 'jobs' | 'meetings' | 'travel';
  kicker: string;
  title: string;
  signal: ReactNode;
  signalLabel: string;
  meta?: ReactNode;
  metaAttention?: boolean;
  primaryLabel?: string;
  primaryHref?: string;
  primaryTestId?: string;
  secondaryLabel?: string;
  secondaryHref?: string;
  secondaryTestId?: string;
  signalTestId?: string;
  readoutTestId?: string;
  activeCount?: number;
  upcomingCount?: number;
  onPrimary?: () => void;
  testId: string;
};

/**
 * Single production header owner for Jobs, Meetings and Travel on mobile and
 * desktop. It renders the shared PageHeader frame so the dark ink card, the
 * blue line with the per-page squiggle point, the top-right readout and the
 * command row stay identical on every surface.
 */
export default function SurfaceInstrument(p: SurfaceInstrumentProps) {
  const context =
    p.surface === 'jobs' ? 'WORK REGISTER' : p.surface === 'meetings' ? 'CONVERSATION RECORD' : 'MOVEMENT PLAN';

  const actions = (
    <>
      {p.secondaryHref && p.secondaryLabel ? (
        <Link href={p.secondaryHref} className="ins-surface-instrument__secondary" data-testid={p.secondaryTestId}>
          {p.secondaryLabel}
        </Link>
      ) : null}
      {p.primaryHref && p.primaryLabel ? (
        <Link href={p.primaryHref} className="btn-steel ins-surface-instrument__action" data-testid={p.primaryTestId}>
          {p.primaryLabel}
        </Link>
      ) : p.onPrimary && p.primaryLabel ? (
        <button
          type="button"
          className="btn-steel ins-surface-instrument__action gooey-add"
          onClick={p.onPrimary}
          data-testid={p.primaryTestId}
        >
          <span aria-hidden="true" className="gooey-plus">+</span>
          {p.primaryLabel}
        </button>
      ) : null}
    </>
  );

  return (
    <PageHeader
      surface={p.surface === 'jobs' ? 'jobs' : p.surface}
      className={`ins-surface-instrument ins-surface-instrument--constructed ins-surface-instrument--${p.surface} ${
        p.surface === 'travel' ? 'ins-travel-instrument' : 'ins-jm-instrument'
      } ${p.surface === 'jobs' ? 'ins-jm-instrument--jobs' : ''}`}
      ariaLabel={`${p.title} instrument`}
      testId={p.testId}
      surfaceInstrument={p.surface}
      eyebrow={p.kicker}
      title={p.title}
      heroClassName="ins-surface-instrument__hero"
      identityClassName="ins-surface-instrument__identity"
      eyebrowClassName="ins-surface-instrument__eyebrow"
      readoutClassName="ins-surface-instrument__readout"
      readout={{
        label: p.signalLabel,
        value: p.signal,
        meta: p.meta,
        attention: p.metaAttention,
        testId: p.readoutTestId,
        valueTestId: p.signalTestId,
      }}
      context={context}
      commandClassName="ins-surface-instrument__command"
      actions={actions}
      dataAttrs={{
        'data-active-count': p.activeCount != null ? String(p.activeCount) : undefined,
        'data-upcoming-count': p.upcomingCount != null ? String(p.upcomingCount) : undefined,
      }}
    />
  );
}
