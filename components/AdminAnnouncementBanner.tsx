'use client';

import { useEffect, useState } from 'react';
import { apiUrl } from '@/lib/authedFetch';

type Announcement = { id: string; title: string; body: string; tone: 'info' | 'warning' };

/**
 * Dismissible app banner for the newest live announcement. Shown only when
 * the announcements_enabled feature flag is on and the announcement is within
 * its start and end window. Dismissal is remembered per announcement id.
 */
export default function AdminAnnouncementBanner({ accessToken }: { accessToken: string | null }) {
  const [item, setItem] = useState<Announcement | null>(null);

  useEffect(() => {
    if (!accessToken) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(apiUrl('/api/announcements/active'), {
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: 'no-store',
        });
        if (!res.ok) return;
        const payload = await res.json();
        const a = payload?.announcement as Announcement | null;
        if (cancelled || !a) return;
        let seen = '';
        try {
          seen = window.localStorage.getItem('dokkit-announcement-dismissed') || '';
        } catch {
          /* storage unavailable */
        }
        if (seen !== a.id) setItem(a);
      } catch {
        /* banner is optional */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [accessToken]);

  if (!item) return null;

  function dismiss() {
    if (!item) return;
    try {
      window.localStorage.setItem('dokkit-announcement-dismissed', item.id);
    } catch {
      /* storage unavailable */
    }
    setItem(null);
  }

  return (
    <div
      className={`announcement-banner${item.tone === 'warning' ? ' announcement-banner-warning' : ''}`}
      role="status"
      aria-label="Announcement"
    >
      <div className="announcement-banner-copy">
        <strong>{item.title}</strong>
        <span>{item.body}</span>
      </div>
      <button type="button" className="announcement-banner-close" onClick={dismiss} aria-label="Dismiss announcement">
        Dismiss
      </button>
    </div>
  );
}
