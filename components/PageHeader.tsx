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

import { useLayoutEffect, useRef, ViewTransition, type CSSProperties, type ReactNode } from 'react';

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
 * One flowing wave rail. Every page shows the same full-width wave family at
 * the same place in the header; each page uses its own phase so the curve
 * changes shape as the header morphs, while the continuous flow animation
 * carries the line along at a calm, even speed.
 */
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

const WAVE_WIDTH = 300;
const WAVE_HEIGHT = 18;
const WAVE_POINTS = 64;

function wavePathFor(point: number) {
  // Two gentle cycles plus a softer third harmonic keep the curve organic and
  // exactly periodic across the 300-unit rail, so the looping track is seamless.
  const phase = point * Math.PI * 4;
  let d = '';
  for (let index = 0; index <= WAVE_POINTS; index += 1) {
    const x = (index / WAVE_POINTS) * WAVE_WIDTH;
    const t = (x / WAVE_WIDTH) * Math.PI * 2;
    const y =
      WAVE_HEIGHT / 2 +
      2.85 * Math.sin(2 * t + phase) +
      0.85 * Math.sin(3 * t + phase * 1.35);
    d += `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(2)}`;
  }
  return d;
}

/**
 * The shared mark: one full-width flowing wave with a soft glow and a crisp
 * stroke. Two copies sit on a looping track so the wave travels smoothly along
 * the line; each page uses a different phase of the same wave family.
 */
export function HeaderSquiggle({
  surface,
  className = '',
}: {
  surface: HeaderSurface;
  className?: string;
}) {
  const point = HEADER_SQUIGGLE_POINTS[surface] ?? HEADER_SQUIGGLE_POINTS.other;
  const shape = wavePathFor(point);
  return (
    <div
      className={`page-header__line ${className}`.trim()}
      role="img"
      aria-label="Flowing blue wave accent"
      data-squiggle-point={point.toFixed(2)}
      data-wave-index={SURFACE_WAVE_INDEX[surface] ?? 0}
    >
      <div className="page-header__wave-track" aria-hidden="true">
        {[0, 1].map((copy) => (
          <svg
            key={copy}
            className="page-header__wave"
            viewBox={`0 0 ${WAVE_WIDTH} ${WAVE_HEIGHT}`}
            preserveAspectRatio="none"
            aria-hidden="true"
            focusable="false"
          >
            <path className="page-header__wave-glow" d={shape} fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            <path className="page-header__wave-stroke" d={shape} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          </svg>
        ))}
      </div>
    </div>
  );
}

/**
 * Shrinks a single line of text just enough to sit inside its slot. Real
 * values are never clipped or replaced with an ellipsis: they scale down and
 * stay whole when the phone is narrow or the system font is larger.
 */
export function FitText({
  as: Tag = 'span',
  className = '',
  children,
  ...rest
}: {
  as?: 'span' | 'strong' | 'h1';
  className?: string;
  children?: ReactNode;
} & Record<string, unknown>) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let baseSize = 0;
    const fit = () => {
      const available = el.clientWidth;
      if (!available) return;
      const hasInline = Boolean(el.style.fontSize);
      const needed = el.scrollWidth;
      if (needed > available + 0.5) {
        const cs = getComputedStyle(el);
        if (!baseSize || !hasInline) baseSize = parseFloat(cs.fontSize) || 14;
        const base = baseSize;
        const current = hasInline ? parseFloat(cs.fontSize) || base : base;
        let next = Math.max(9, Math.floor(current * (available / needed) * 0.985 * 10) / 10);
        if (next > current) next = current;
        el.style.fontSize = `${next}px`;
        while (el.scrollWidth > available + 0.5 && next > 9) {
          next = Math.max(9, Math.round((next - 0.2) * 10) / 10);
          el.style.fontSize = `${next}px`;
        }
      } else if (hasInline && baseSize) {
        const current = parseFloat(getComputedStyle(el).fontSize) || baseSize;
        if (current < baseSize - 0.05) {
          el.style.removeProperty('font-size');
          if (el.scrollWidth > available + 0.5) el.style.fontSize = `${current}px`;
        }
      }
    };
    let lastWidth = el.clientWidth;
    fit();
    const onResize = () => {
      const width = el.clientWidth;
      if (width === lastWidth) return;
      lastWidth = width;
      fit();
    };
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    observer?.observe(el);
    const mutations = typeof MutationObserver !== 'undefined'
      ? new MutationObserver(fit)
      : null;
    mutations?.observe(el, { childList: true, subtree: true, characterData: true });
    const onWindowResize = () => fit();
    window.addEventListener('resize', onWindowResize);
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(fit).catch(() => undefined);
    }
    return () => {
      window.removeEventListener('resize', onWindowResize);
      observer?.disconnect();
      mutations?.disconnect();
    };
  }, [children, className]);
  return (
    <Tag ref={ref as never} className={className} {...rest}>
      {children}
    </Tag>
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
      <FitText
        as="strong"
        className={`page-header__signal ${readoutClassName ? `${readoutClassName}-strong` : ''}`.trim()}
        data-testid={readout.valueTestId}
      >
        {readout.value}
      </FitText>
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
              <FitText as="h1" className={`page-header__title ${titleClassName}`.trim()}>{title}</FitText>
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
                  <FitText as="span" className="page-header__stat-label">{stat.label}</FitText>
                  <FitText as="strong" className="page-header__stat-value" data-testid={stat.testId}>{stat.value}</FitText>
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
