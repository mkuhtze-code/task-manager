'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  SectionGlyph,
  useSurfaceNavController,
  type NavSurface,
} from '@/components/SurfaceNav';
import type { InstrumentLens } from '@/components/instrument/AppShell';

/**
 * SystemDock owns the mobile root navigation markup and visual states.
 * SurfaceNav supplies the existing route, entitlement, and visit-tracking behavior.
 */
export default function SystemDock({
  lens,
  onAdd,
  addLabel,
}: {
  lens: InstrumentLens;
  onAdd?: () => void;
  addLabel?: string;
}) {
  const { ordered, isPro, onTab } = useSurfaceNavController(lens as NavSurface);
  const pathname = usePathname() || '/';
  const tabs = [...ordered.slice(0, 1), { key: 'incoming' as const, label: 'Incoming', path: '/incoming' }, ...ordered.slice(1)];

  return (
    <nav
      className="ins-system-dock"
      aria-label="Primary navigation"
      data-instrument-dock
      data-active-lens={lens}
      data-has-primary={onAdd ? 'true' : 'false'}
    >
      <div className="ins-system-dock__tabs" role="tablist" aria-orientation="horizontal">
        {tabs.map((item) => {
          if (item.key === 'incoming') {
            const active = pathname.startsWith('/incoming');
            return (
              <Link
                key="incoming"
                href="/incoming"
                role="tab"
                className={['ins-system-dock__tab', active ? 'is-active' : ''].filter(Boolean).join(' ')}
                data-lens="incoming"
                data-active={active ? 'true' : undefined}
                aria-selected={active}
                aria-current={active ? 'page' : undefined}
              >
                <span className="ins-system-dock__icon" aria-hidden="true"><IncomingGlyph /></span>
                <span className="ins-system-dock__label">Incoming</span>
              </Link>
            );
          }
          const { key, label, path, pro } = item;
          const isCurrent = key === lens;
          const locked = Boolean(pro && !isPro);
          return (
            <button
              key={key}
              type="button"
              role="tab"
              className={[
                'ins-system-dock__tab',
                isCurrent ? 'is-active' : '',
                locked ? 'is-locked' : '',
              ].filter(Boolean).join(' ')}
              data-lens={key}
              data-active={isCurrent ? 'true' : undefined}
              aria-selected={isCurrent}
              aria-current={isCurrent ? 'page' : undefined}
              aria-label={locked ? `${label} (plan)` : label}
              onClick={() => onTab(key, path, pro)}
            >
              <span className="ins-system-dock__icon" aria-hidden="true">
                <SectionGlyph surface={key} />
              </span>
              <span className="ins-system-dock__label">{label}</span>
            </button>
          );
        })}
      </div>

      {onAdd ? (
        <button
          type="button"
          className="ins-system-dock__primary"
          onClick={onAdd}
          aria-label={addLabel ?? 'Add'}
        >
          <PlusIconFallback />
        </button>
      ) : null}
    </nav>
  );
}

function IncomingGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
      <path d="M4 5h16v14H4z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="m4.5 6 7.5 6 7.5-6M8 16h8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function PlusIconFallback() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">
      <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
