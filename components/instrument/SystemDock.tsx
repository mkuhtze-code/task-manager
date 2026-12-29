'use client';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { prefetchNavRoutes } from '@/lib/navigation/prefetchRoutes';
import { authedGet } from '@/lib/authedFetch';
import { SectionGlyph, useSurfaceNavController, type NavSurface } from '@/components/SurfaceNav';
import { useTravellingIndicator } from '@/hooks/useTravellingIndicator';
import { useVisibleInterval } from '@/hooks/useVisibleInterval';
import { useSelectionHop } from '@/lib/ui/motion';
import { lensForPath } from '@/lib/navigation/spine';
import type { InstrumentLens } from '@/components/instrument/AppShell';
type QueueResponse = { proposals?: Array<{ proposals?: Array<{ status?: string }> }> };
export default function SystemDock({ lens, onAdd, addLabel, settings }: { lens: InstrumentLens; onAdd?: () => void; addLabel?: string; settings?: ReactNode }) {
  const pathname = usePathname() || '/';
  const router = useRouter();
  // The path is the source of truth. Lens routes keep their tab. The Incoming
  // queue keeps every tab neutral and marks the Incoming action instead. Other
  // utility screens (Connections, Claude/MCP, admin, account) sit under Today
  // so the permanent dock always shows where the user is.
  const currentLens = lensForPath(pathname);
  const onTeams = pathname === '/teams' || pathname.startsWith('/teams/');
  const onIncomingRoute = pathname === '/incoming' || pathname.startsWith('/incoming/');
  const utilityLens = currentLens ?? 'today';
  const activeKey = (onTeams ? 'teams' : onIncomingRoute ? 'incoming' : utilityLens) as NavSurface;
  const { ordered, isPro, onTab } = useSurfaceNavController(activeKey);
  const { containerRef, registerTab } = useTravellingIndicator(activeKey);
  const selectionHop = useSelectionHop(activeKey);
  const [incomingCount, setIncomingCount] = useState(0);

  // Warm the other tabs only after the first screen has loaded and the main
  // thread is idle, so a tap does not wait for the route chunk and RSC fetch.
  useEffect(() => {
    if (!isPro) return;
    let timer: number | undefined;
    let idle: number | undefined;
    let cancelled = false;
    const run = () => {
      if (cancelled) return;
      prefetchNavRoutes(router, ordered, activeKey, isPro);
    };
    const start = () => {
      timer = window.setTimeout(() => {
        const w = window as Window & {
          requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => number;
        };
        if (typeof w.requestIdleCallback === 'function') {
          idle = w.requestIdleCallback(run, { timeout: 1000 });
        } else {
          run();
        }
      }, 500);
    };
    if (document.readyState === 'complete') start();
    else window.addEventListener('load', start, { once: true });
    return () => {
      cancelled = true;
      window.removeEventListener('load', start);
      if (timer !== undefined) window.clearTimeout(timer);
      const w = window as Window & { cancelIdleCallback?: (id: number) => void };
      if (idle !== undefined && typeof w.cancelIdleCallback === 'function') {
        w.cancelIdleCallback(idle);
      }
    };
  }, [activeKey, isPro, ordered, router]);
  const refreshIncoming = useCallback(async () => {
    try {
      const result = await authedGet<QueueResponse>('/api/incoming/proposals');
      if (!result.ok) return;
      setIncomingCount((result.data.proposals ?? []).reduce((sum, batch) =>
        sum + (batch.proposals ?? []).filter(item => item.status !== 'created' && item.status !== 'excluded').length, 0));
    } catch { /* retain last known count on transient network failure */ }
  }, []);
  useEffect(() => {
    void refreshIncoming();
    window.addEventListener('focus', refreshIncoming);
    return () => { window.removeEventListener('focus', refreshIncoming); };
  }, [refreshIncoming]);

  // Hidden pages do not poll. Returning to the page refreshes at once.
  useVisibleInterval(refreshIncoming, 30000);
  const onIncoming = onIncomingRoute;
  const showIncoming = incomingCount > 0 || onIncoming;
  return (
    <nav className="ins-system-dock" aria-label="Primary navigation" data-instrument-dock data-active-lens={lens}
      data-current-lens={onTeams ? 'teams' : onIncomingRoute ? 'none' : utilityLens}
      data-tab-count={ordered.length}
      data-hop={selectionHop ? 'true' : undefined}
      data-has-primary={onAdd ? 'true' : 'false'} data-has-incoming={showIncoming ? 'true' : 'false'}>
      <div className="ins-system-dock__tabs" role="tablist" aria-orientation="horizontal" ref={containerRef}>
        <span className="ins-system-dock__indicator" aria-hidden="true" role="presentation" />
        {ordered.map(item => {
          const { key, label, path, pro } = item;
          const isCurrent = key === activeKey;
          const locked = Boolean(pro && !isPro);
          return <button key={key} type="button" role="tab" ref={registerTab(key)}
            className={['ins-system-dock__tab', isCurrent ? 'is-active' : '', locked ? 'is-locked' : ''].filter(Boolean).join(' ')}
            data-lens={key} data-active={isCurrent ? 'true' : undefined} aria-selected={isCurrent}
            aria-current={isCurrent ? 'page' : undefined} aria-label={locked ? label + ' (plan)' : label}
            onClick={() => void onTab(key, path, pro)}>
            <span className="ins-system-dock__icon" aria-hidden="true"><SectionGlyph surface={key} /></span>
            <span className="ins-system-dock__label">{label}</span>
          </button>;
        })}
      </div>
      <div className="ins-system-dock__actions">
        {showIncoming ? <Link href="/incoming" className="ins-system-dock__incoming"
          aria-current={onIncoming ? 'page' : undefined}
          aria-label={incomingCount > 0 ? incomingCount + ' incoming proposals need review' : 'Incoming'} title="Incoming">
          <MailIcon />{incomingCount > 0 ? <span className="ins-system-dock__incoming-count">{incomingCount > 99 ? '99+' : incomingCount}</span> : null}
        </Link> : null}
        {onAdd ? <button type="button" className="ins-system-dock__primary" onClick={onAdd} aria-label={addLabel ?? 'Add'}><PlusIconFallback /><span className="ins-system-dock__primary-label">{addLabel ?? 'Capture'}</span></button> : null}
        {settings ? <div className="ins-system-dock__settings">{settings}</div> : null}
      </div>
    </nav>
  );
}
function MailIcon() {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">
    <path d="M3.5 6.5h17v12h-17z" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" />
    <path d="m4 7 8 6 8-6" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}
function PlusIconFallback() {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">
    <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
  </svg>;
}
