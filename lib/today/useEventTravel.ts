'use client';

import { useEffect, useState } from 'react';
import { authedGet } from '@/lib/authedFetch';
import type { EventTravelSummary } from '@/lib/mobility/eventTravel';

export type EventTravelResponse = {
  schemaVersion?: number;
  date?: string | null;
  timeZone?: string;
  origin?: { label: string } | null;
  returnTo?: { label: string } | null;
  startPointMissing?: boolean;
  events: EventTravelSummary[];
  provider?: string;
  noTime?: boolean;
  error?: string;
};

/** Read drive times and travel blocks for one day, or for one meeting. */
export function useEventTravel(input: {
  date?: string | null;
  meetingId?: string | null;
  enabled?: boolean;
  refreshKey?: string;
}) {
  const { date = null, meetingId = null, enabled = true, refreshKey = '' } = input;
  const [data, setData] = useState<EventTravelResponse | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!enabled || (!date && !meetingId)) {
      setData(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const query = meetingId
      ? `meetingId=${encodeURIComponent(meetingId)}`
      : `date=${encodeURIComponent(date!)}`;
    void authedGet<EventTravelResponse>(`/api/mobility/event-travel?${query}`)
      .then((result) => {
        if (cancelled) return;
        if (result.ok && result.data && !result.data.error) {
          setData({
            ...result.data,
            events: Array.isArray(result.data.events) ? result.data.events : [],
          });
        } else setData(null);
      })
      .catch(() => { if (!cancelled) setData(null); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [date, meetingId, enabled, refreshKey]);

  return { data, loading };
}
