'use client';

/**
 * Dokkit shared page header.
 *
 * Every main page renders this one component. Only the information changes:
 * upper label, title, supporting lines, one readout in the top-right, a stats
 * row and one action row. The frame, padding, rounding, dark ink card, faint
 * grid and the blue line are identical everywhere.
 *
 * The blue line: one thin line in the same place under the supporting lines
 * and at the same total length on every page. A smooth wave sits at a fixed
 * point along that line. Each page owns one point so the line reads as the
 * same line seen at a different part. The map below is the single source of
 * truth: pick a free position for a new page (values are 0..1 along the line,
 * where 0 is the left end and 1 is the right end) and keep it stable.
 */

import { ViewTransition, type CSSProperties, type ReactNode } from 'react';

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
 * Fixed wave point per page (0 = left end, 1 = right end of the line).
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

/**
 * Four hand-tuned smooth wave shapes, all on the same 72×14 rail. Each is a
 * continuous curve (no sharp corners) with the same stroke and height, so
 * moving between pages slides the same wave family along the line and changes
 * its shape. Shapes are assigned by a stable per-surface index.
 */
const HEADER_WAVE_SHAPES = [
  'M2 7 C12 1.5 20 1.5 30 7 C40 12.5 48 12.5 58 7 C63 4.1 67 4.1 70 7',
  'M2 7 C8 2.5 16 2.5 22 7 C28 11.5 34 11.5 40 7 C46 2.5 54 2.5 60 7 C64 9.7 68 9.7 70 7',
  'M2 7 C7 12 13 12 18 7 C23 2 29 2 34 7 C39 12 45 12 50 7 C55 2 63 2 70 7',
  'M2 7 C8 12.5 16 12.5 24 7 C32 1.5 42 1.5 50 7 C56 10.8 64 10.8 70 7',
] as const;

const SURFACE_WAVE_INDEX: Record<HeaderSurface, number> = {
  today: 0,
  jobs: 1,
  meetings: 2,
  travel: 3,
  calendar: 1,
  patterns: 2,
  settings: 3,
  teams: 0,
  incoming: 1,
  connections: 2,
  account: 3,
  help: 0,
  contact: 1,
  billing: 2,
  detail: 3,
  other: 0,
};

export const MAIN_HEADER_SURFACES: ReadonlySet<HeaderSurface> = new Set([
  'today',
  'jobs',
  'meetings',
  'travel',
]);

const WAVE_WIDTH = 72;

/**
 * The shared mark: one thin blue line, same place and length on every page,
 * plus one smooth wave that sits at the surface's fixed point.
 */
export function HeaderSquiggle({
  surface,
  className = '',
}: {
  surface: HeaderSurface;
  className?: string;
}) {
  const point = HEADER_SQUIGGLE_POINTS[surface] ?? HEADER_SQUIGGLE_POINTS.other;
  const shape = HEADER_WAVE_SHAPES[SURFACE_WAVE_INDEX[surface] ?? 0];
  const waveStyle = {
    left: `calc((100% - ${WAVE_WIDTH}px) * ${point})`,
  } as CSSProperties;
  return (
    <div
      className={`page-header__line ${className}`.trim()}
      role="img"
      aria-label={`Page mark: same blue line, wave at ${Math.round(point * 100)} percent`}
      data-squiggle-point={point.toFixed(2)}
      data-wave-index={SURFACE_WAVE_INDEX[surface] ?? 0}
    >
      <svg
        className="page-header__line-base"
        viewBox="0 0 300 14"
        preserveAspectRatio="none"
        aria-hidden="true"
        focusable="false"
      >
        <line
          x1="0"
          y1="7"
          x2="300"
          y2="7"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <svg
        className="page-header__wave"
        style={waveStyle}
        viewBox="0 0 72 14"
        aria-hidden="true"
        focusable="false"
      >
        <path
          d={shape}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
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
  const unified = MAIN_HEADER_SURFACES.has(surface);

  return (
    <>
      <ViewTransition name="dokkit-page-header">
        <section
          className={`page-header ${unified ? 'page-header--unified' : ''} ${className}`.trim()}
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
            </div>
            {aside}
          </div>
          {supporting ? (
            <div className={`page-header__supporting ${supportingClassName}`.trim()}>{supporting}</div>
          ) : null}
          <HeaderSquiggle surface={surface} />
          {children}
          {stats && stats.length ? (
            <div
              className={`page-header__stats ${statsClassName}`.trim()}
              aria-label={surface === 'today' ? 'Committed demand and remaining workday time' : undefined}
            >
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
      </ViewTransition>
      {after ? <div className="page-header__after">{after}</div> : null}
    </>
  );
}
