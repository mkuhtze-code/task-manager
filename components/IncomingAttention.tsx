'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { authedGet } from '@/lib/authedFetch';

type QueueResponse = { proposals?: Array<{ proposals?: Array<{ status?: string }> }>; error?: string };

export default function IncomingAttention() {
  const pathname = usePathname() || '/';
  const [count, setCount] = useState(0);
  const refresh = useCallback(async () => {
    try {
      const result = await authedGet<QueueResponse>('/api/incoming/proposals');
      if (!result.ok) return;
      const total = (result.data.proposals ?? []).reduce((sum, batch) => sum + (batch.proposals ?? []).filter((item) => item.status !== 'created' && item.status !== 'excluded').length, 0);
      setCount(total);
    } catch { /* Keep the last known count; transient network failures should not hide work. */ }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30000);
    window.addEventListener('focus', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [refresh, pathname]);

  if (count <= 0 || pathname.startsWith('/incoming')) return null;

  return (
    <Link href="/incoming" className="incoming-attention" aria-label={count + ' incoming proposals need review'}>
      <span className="incoming-attention__glyph" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="21" height="21" fill="none"><path d="M4 5h16v14H4z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/><path d="m4.5 6 7.5 6 7.5-6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/></svg>
      </span>
      <span>Incoming</span>
      <span className="incoming-attention__count">{count > 99 ? '99+' : count}</span>
    </Link>
  );
}
