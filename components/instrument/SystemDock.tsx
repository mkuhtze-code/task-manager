'use client';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { authedGet } from '@/lib/authedFetch';
import { SectionGlyph, useSurfaceNavController, type NavSurface } from '@/components/SurfaceNav';
import { useTravellingIndicator } from '@/hooks/useTravellingIndicator';
import { lensForPath } from '@/lib/navigation/spine';
import type { InstrumentLens } from '@/components/instrument/AppShell';
type QueueResponse = { proposals?: Array<{ proposals?: Array<{ status?: string }> }> };
export default function SystemDock({ lens, onAdd, addLabel, settings }: { lens: InstrumentLens; onAdd?: () => void; addLabel?: string; settings?: ReactNode }) {
  const pathname = usePathname() || '/';
  // The path is the source of truth. On a queue route such as /incoming no
  // lens is current, so every tab stays tappable and the Incoming action
  // carries the selected state instead.
  const currentLens = lensForPath(pathname);
  const activeKey = (currentLens ?? 'incoming') as NavSurface;
  const { ordered, isPro, onTab } = useSurfaceNavController(activeKey);
  const { containerRef, registerTab } = useTravellingIndicator(activeKey);
  const [incomingCount, setIncomingCount] = useState(0);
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
    const timer = window.setInterval(() => void refreshIncoming(), 30000);
    window.addEventListener('focus', refreshIncoming);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refreshIncoming); };
  }, [refreshIncoming]);
  const onIncoming = pathname === '/incoming' || pathname.startsWith('/incoming/');
  const showIncoming = incomingCount > 0 || onIncoming;
  return (
    <nav className="ins-system-dock" aria-label="Primary navigation" data-instrument-dock data-active-lens={lens}
      data-current-lens={currentLens ?? 'none'}
      data-has-primary={onAdd ? 'true' : 'false'} data-has-incoming={showIncoming ? 'true' : 'false'}>
      <div className="ins-system-dock__tabs" role="tablist" aria-orientation="horizontal" ref={containerRef}>
        <span className="ins-system-dock__indicator" aria-hidden="true" role="presentation" />
        {ordered.map(item => {
          const { key, label, path, pro } = item;
          const isCurrent = key === currentLens;
          const locked = Boolean(pro && !isPro);
          return <button key={key} type="button" role="tab" ref={registerTab(key)}
            className={['ins-system-dock__tab', isCurrent ? 'is-active' : '', locked ? 'is-locked' : ''].filter(Boolean).join(' ')}
            data-lens={key} data-active={isCurrent ? 'true' : undefined} aria-selected={isCurrent}
            aria-current={isCurrent ? 'page' : undefined} aria-label={locked ? label + ' (plan)' : label}
            onClick={() => onTab(key, path, pro)}>
            <span className="ins-system-dock__icon" aria-hidden="true"><SectionGlyph surface={key} /></span>
            <span className="ins-system-dock__label">{label}</span>
          </button>;
        })}
      </div>
      <div className="ins-system-dock__actions">
        {settings ? <div className="ins-system-dock__settings">{settings}</div> : null}
        {showIncoming ? <Link href="/incoming" className="ins-system-dock__incoming"
          aria-current={onIncoming ? 'page' : undefined}
          aria-label={incomingCount > 0 ? incomingCount + ' incoming proposals need review' : 'Incoming'} title="Incoming">
          <MailIcon />{incomingCount > 0 ? <span className="ins-system-dock__incoming-count">{incomingCount > 99 ? '99+' : incomingCount}</span> : null}
        </Link> : null}
        {onAdd ? <button type="button" className="ins-system-dock__primary" onClick={onAdd} aria-label={addLabel ?? 'Add'}><PlusIconFallback /></button> : null}
      </div>
    </nav>
  );
}
function MailIcon() {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">
    <path d="M3.5 6.5h17v12h-17z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    <path d="m4 7 8 6 8-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}
function PlusIconFallback() {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">
    <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>;
}
