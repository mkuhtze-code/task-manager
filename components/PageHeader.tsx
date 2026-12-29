'use client';

/**
 * Dokkit shared page header.
 *
 * Every main page renders this one component. Only the information changes:
 * upper label, title, supporting line, one readout/badge in the top-right,
 * a stats row, and one action button. The frame, padding, rounding, dark ink
 * card, faint grid and the blue line are identical everywhere.
 *
 * The blue line: one thin line in the same place under the title and at the
 * same total length on every page. A short squiggle section sits at a fixed
 * point along that line. Each page owns one point so the line reads as the
 * same line seen at a different part. The map below is the single source of
 * truth: pick a free position for a new page (values are 0..1 along the line,
 * where 0 is the left end and 1 is the right end) and keep it stable.
 */

import type { ReactNode } from 'react';

export type HeaderSurface =
  | 'today'
  | 'jobs'
  | 'meetings'
  | 'travel'
  | 'calendar'
  | 'patterns'
  | 'settings'
  | 'teams'
  | 'incoming'
  | 'connections'
  | 'account'
  | 'help'
  | 'contact'
  | 'billing'
  | 'detail'
  | 'other';

/**
 * Fixed squiggle point per page (0 = left end, 1 = right end of the line).
 * Taken: today 0.06, settings 0.14, help 0.22, jobs 0.27, contact 0.32,
 * teams 0.36, calendar 0.45, detail 0.5, incoming 0.55, meetings 0.64,
 * connections 0.7, patterns 0.78, account 0.86, travel 0.94, billing 0.4.
 * Free bands: 0.00, 0.09, 0.18, 0.24, 0.30, 0.42, 0.52, 0.60, 0.74, 0.82, 0.90, 1.00.
 */
export const HEADER_SQUIGGLE_POINTS: Record<HeaderSurface, number> = {
  today: 0.06,
  jobs: 0.27,
  meetings: 0.64,
  travel: 0.94,
  calendar: 0.45,
  patterns: 0.78,
  settings: 0.14,
  teams: 0.36,
  incoming: 0.55,
  connections: 0.7,
  account: 0.86,
  help: 0.22,
  contact: 0.32,
  billing: 0.4,
  detail: 0.5,
  other: 0.5,
};

const LINE_LEFT = 2;
const LINE_RIGHT = 238;
const SQUIGGLE_WIDTH = 46;

/** One fixed squiggle shape, placed at a point along the same total line. */
export function HeaderSquiggle({
  surface,
  className = '',
}: {
  surface: HeaderSurface;
  className?: string;
}) {
  const point = HEADER_SQUIGGLE_POINTS[surface] ?? HEADER_SQUIGGLE_POINTS.other;
  const start = LINE_LEFT + point * (LINE_RIGHT - LINE_LEFT - SQUIGGLE_WIDTH);
  const x = (offset: number) => (start + offset).toFixed(2);
  const squiggle = `M${x(0)} 6 C${x(6)} 2.2 ${x(12)} 9.8 ${x(18)} 6 S${x(30)} 2.2 ${x(36)} 6 S${x(42)} 9.8 ${x(46)} 6`;
  return (
    <svg
      className={`page-header__line ${className}`.trim()}
      viewBox="0 0 240 12"
      preserveAspectRatio="none"
      role="img"
      aria-label={`Page mark: same blue line, squiggle at ${Math.round(point * 100)} percent`}
      data-squiggle-point={point.toFixed(2)}
      focusable="false"
    >
      <line
        x1={LINE_LEFT}
        y1="6"
        x2={LINE_RIGHT}
        y2="6"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={squiggle}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export type PageHeaderStat = {
  label: string;
  value: ReactNode;
  testId?: string;
};

export type PageHeaderProps = {
  surface: HeaderSurface;
  eyebrow: ReactNode;
  title: ReactNode;
  supporting?: ReactNode;
  readout?: {
    label: ReactNode;
    value: ReactNode;
    meta?: ReactNode;
    attention?: boolean;
    testId?: string;
    readoutTestId?: string;
    valueTestId?: string;
  } | null;
  badge?: ReactNode;
  stats?: PageHeaderStat[];
  context?: ReactNode;
  actions?: ReactNode;
  /** Extra content inside the card between the blue line and the stats row. */
  children?: ReactNode;
  /** Content under the card (for example Today's secondary tool row). */
  after?: ReactNode;
  className?: string;
  heroClassName?: string;
  identityClassName?: string;
  eyebrowClassName?: string;
  titleClassName?: string;
  supportingClassName?: string;
  asideClassName?: string;
  readoutClassName?: string;
  statsClassName?: string;
  commandClassName?: string;
  ariaLabel?: string;
  role?: 'banner' | 'region';
  testId?: string;
  surfaceInstrument?: string;
  'data-surface-instrument'?: string;
  dataAttrs?: Record<string, string | undefined>;
  'data-loading'?: string;
};

export default function PageHeader({
  surface,
  eyebrow,
  title,
  supporting,
  readout,
  badge,
  stats,
  context,
  actions,
  children,
  after,
  className = '',
  heroClassName = '',
  identityClassName = '',
  eyebrowClassName = '',
  titleClassName = '',
  supportingClassName = '',
  asideClassName = '',
  readoutClassName = '',
  statsClassName = '',
  commandClassName = '',
  ariaLabel,
  role,
  testId,
  surfaceInstrument,
  'data-surface-instrument': dataSurfaceInstrument,
  dataAttrs,
  'data-loading': dataLoading,
}: PageHeaderProps) {
  const aside = readout ? (
    <div
      className={`page-header__readout ${readoutClassName}`.trim()}
      role="group"
      aria-live="polite"
      data-testid={readout.readoutTestId}
      aria-label={typeof readout.label === 'string' ? readout.label : undefined}
    >
      <span className={`page-header__readout-label ${readoutClassName ? `${readoutClassName}-label` : ''}`.trim()} data-testid={readout.testId}>
        {readout.label}
      </span>
      <strong className={`page-header__signal ${readoutClassName ? `${readoutClassName}-strong` : ''}`.trim()} data-testid={readout.valueTestId}>
        {readout.value}
      </strong>
      {readout.meta ? (
        <span className="page-header__meta" data-attention={readout.attention ? 'true' : 'false'}>
          {readout.meta}
        </span>
      ) : null}
    </div>
  ) : badge ? (
    <div className={`page-header__aside ${asideClassName}`.trim()}>{badge}</div>
  ) : null;

  const attrs = dataAttrs ?? {};

  return (
    <>
      <section
        className={`page-header ${className}`.trim()}
        aria-label={ariaLabel}
        role={role}
        data-testid={testId}
        data-page-header
        data-header-surface={surface}
        data-surface-instrument={dataSurfaceInstrument ?? surfaceInstrument}
        data-loading={attrs['data-loading'] ?? dataLoading}
        data-surface-root={attrs['data-surface-root']}
        data-active-count={attrs['data-active-count']}
        data-upcoming-count={attrs['data-upcoming-count']}
        data-selected-day={attrs['data-selected-day']}
        data-capacity-state={attrs['data-capacity-state']}
        data-overloaded={attrs['data-overloaded']}
      >
        <div className={`page-header__hero ${heroClassName}`.trim()}>
          <div className={`page-header__identity ${identityClassName}`.trim()}>
            <p className={`page-header__eyebrow ${eyebrowClassName}`.trim()}>{eyebrow}</p>
            <h1 className={`page-header__title ${titleClassName}`.trim()}>{title}</h1>
            {supporting ? (
              <div className={`page-header__supporting ${supportingClassName}`.trim()}>{supporting}</div>
            ) : null}
          </div>
          {aside}
        </div>
        <HeaderSquiggle surface={surface} />
        {children}
        {stats && stats.length ? (
          <div className={`page-header__stats ${statsClassName}`.trim()}>
            {stats.map((stat) => (
              <div className="page-header__stat" key={stat.label}>
                <span>{stat.label}</span>
                <strong data-testid={stat.testId}>{stat.value}</strong>
              </div>
            ))}
          </div>
        ) : null}
        {context || actions ? (
          <div className={`page-header__command ${commandClassName}`.trim()}>
            <span className="page-header__command-context">{context}</span>
            {actions ? <div className="page-header__actions">{actions}</div> : null}
          </div>
        ) : null}
      </section>
      {after ? <div className="page-header__after">{after}</div> : null}
    </>
  );
}
