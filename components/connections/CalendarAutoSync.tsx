'use client';

import { useEffect } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { apiUrl } from '@/lib/authedFetch';
import { runWhenIdle } from '@/lib/browser/idle';

/**
 * When the app opens, ask the server to sync calendars. The server rate-limits
 * this to once per five minutes per connection, so ordinary navigation is cheap.
 * A sync failure is shown in Connections; it never blocks capture or Today.
 */
export default function CalendarAutoSync() {
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token || cancelled) return;
        const res = await fetch(apiUrl('/api/calendar/connections'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
          body: JSON.stringify({ force: false }),
        });
        if (!cancelled && res.ok) {
          window.dispatchEvent(new CustomEvent('dokkit:calendar-synced'));
        }
      } catch {
        // Background refresh is best effort. Connections shows any sync error.
      }
    };
    // Background sync waits for idle so it does not compete with first paint.
    const cancelIdle = runWhenIdle(() => { void run(); }, 1500);
    return () => { cancelled = true; cancelIdle(); };
  }, []);
  return null;
}
