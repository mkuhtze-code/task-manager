'use client';

import { useState } from 'react';
import { notFound } from 'next/navigation';
import { SectionGlyph, SURFACE_NAV_ITEMS, type NavSurface } from '@/components/SurfaceNav';
import { useTravellingIndicator } from '@/hooks/useTravellingIndicator';

/**
 * Development-only harness for the dock's travelling indicator (A) and its
 * translucent material (B). It reuses the shipped class names, CSS and the same
 * measurement hook, so the motion here is the motion the real dock uses.
 *
 * Never rendered in production.
 */

const SAMPLE_ROWS = [
  ['Invoice for Harbour St', '25m', 'In progress'],
  ['Call John about the roof quote', '15m', 'Next'],
  ['Drop off keys at the office', '10m', 'Later'],
  ['Review the travel plan for Thursday', '30m', 'Later'],
  ['Write up meeting notes', '20m', 'Later'],
  ['Order replacement hinges', '5m', 'Anytime'],
  ['Send the survey to the client', '15m', 'Anytime'],
  ['Clear the van before the pickup', '10m', 'Anytime'],
  ['Quote the Henderson kitchen', '40m', 'Later'],
  ['Chase the invoice for last month', '10m', 'Later'],
  ['Book the van service', '5m', 'Anytime'],
  ['Pick up the timber order', '30m', 'Anytime'],
  ['Call the plumber back', '10m', 'Anytime'],
];

export default function DockPreviewPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <DockPreview />;
}

function DockPreview() {
  const [lens, setLens] = useState<NavSurface>('today');
  const [dark, setDark] = useState(false);
  const { containerRef, registerTab } = useTravellingIndicator(lens);

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    if (next) document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');
  }

  return (
    <div style={{ paddingBottom: 8 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          padding: '12px 0',
        }}
      >
        <div>
          <div
            style={{
              fontSize: 'var(--text-kicker)',
              letterSpacing: '0.12em',
              textTransform: 'uppercase',
              color: 'var(--ink-muted)',
            }}
          >
            Dev harness
          </div>
          <strong style={{ fontSize: 'var(--text-md)' }}>
            Dock motion — tap the tabs
          </strong>
        </div>
        <button type="button" className="btn btn-ghost" onClick={toggleTheme}>
          {dark ? 'Light' : 'Dark'}
        </button>
      </div>

      <p style={{ fontSize: 13, color: 'var(--ink-muted)', margin: '0 0 16px' }}>
        Scroll the list — the bar is translucent, so content ghosts through it
        as it passes underneath. The indicator is one element travelling between
        tabs, not four separate highlights.
      </p>

      <div style={{ display: 'grid', gap: 8 }}>
        {SAMPLE_ROWS.map(([title, duration, state]) => (
          <div
            key={title}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              padding: '12px 14px',
              background: 'var(--surface)',
              border: '1px solid var(--line-subtle)',
              borderRadius: 'var(--radius-md)',
            }}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14 }}>{title}</div>
              <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{state}</div>
            </div>
            <span
              style={{
                fontSize: 12,
                color: 'var(--ink-muted)',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {duration}
            </span>
          </div>
        ))}
      </div>

      <nav
        className="ins-system-dock"
        aria-label="Primary navigation"
        data-instrument-dock
        data-active-lens={lens}
        data-has-primary="true"
      >
        <div
          className="ins-system-dock__tabs"
          role="tablist"
          aria-orientation="horizontal"
          ref={containerRef}
        >
          <span
            className="ins-system-dock__indicator"
            aria-hidden="true"
            role="presentation"
          />
          {SURFACE_NAV_ITEMS.map(({ key, label }) => {
            const isCurrent = key === lens;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                ref={registerTab(key)}
                className={
                  isCurrent ? 'ins-system-dock__tab is-active' : 'ins-system-dock__tab'
                }
                data-lens={key}
                data-active={isCurrent ? 'true' : undefined}
                aria-selected={isCurrent}
                aria-current={isCurrent ? 'page' : undefined}
                onClick={() => setLens(key)}
              >
                <span className="ins-system-dock__icon" aria-hidden="true">
                  <SectionGlyph surface={key} />
                </span>
                <span className="ins-system-dock__label">{label}</span>
              </button>
            );
          })}
        </div>
        <div className="ins-system-dock__actions">
          <button
            type="button"
            className="ins-system-dock__primary"
            aria-label="Add"
            onClick={() => undefined}
          >
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">
              <path
                d="M12 5v14M5 12h14"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      </nav>
    </div>
  );
}
