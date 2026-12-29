'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { authedGet } from '@/lib/authedFetch';
import { useVisibleInterval } from '@/hooks/useVisibleInterval';

type QueueResponse = { count?: number; error?: string };

export default function IncomingAttention() {
  const pathname = usePathname() || '/';
  const [count, setCount] = useState(0);
  const refresh = useCallback(async () => {
    try {
      const result = await authedGet<QueueResponse>('/api/incoming/proposals?summary=1');
      if (!result.ok || !Number.isFinite(result.data.count)) return;
      setCount(Math.max(0, Math.floor(result.data.count ?? 0)));
    } catch { /* Keep the last known count; transient network failures should not hide work. */ }
  }, []);

  useEffect(() => {
    if (pathname.startsWith('/incoming')) return;
    void refresh();
    window.addEventListener('focus', refresh);
    return () => { window.removeEventListener('focus', refresh); };
  }, [refresh, pathname]);

  // Stop polling on the Incoming screen and while the page is hidden.
  useVisibleInterval(refresh, 30000, !pathname.startsWith('/incoming'));

  if (count <= 0 || pathname.startsWith('/incoming')) return null;

  return (
    <Link href="/incoming" className="incoming-attention" aria-label={count + ' incoming proposals need review'}>
      <span className="incoming-attention__glyph" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="21" height="21" fill="none"><path d="M4 5h16v14H4z" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round"/><path d="m4.5 6 7.5 6 7.5-6" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round"/></svg>
      </span>
      <span>Incoming</span>
      <span className="incoming-attention__count">{count > 99 ? '99+' : count}</span>
    </Link>
  );
}
