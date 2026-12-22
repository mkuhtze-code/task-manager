'use client';

import { useEffect, useState } from 'react';
import DesktopContextLink from '@/components/DesktopContextLink';
import { supabase } from '@/lib/supabaseClient';
import { dateStrFromIso, type ActiveTripSummary } from '@/lib/travelContext';
import PillReveal from '@/components/PillReveal';

function tripDate(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value.length <= 10 ? value + 'T12:00:00' : value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

/**
 * If this meeting falls inside a planned trip, surface the link so the user
 * does not have to reconstruct "I'm away that week" from memory.
 */
export default function MeetingTripPill(props: {
  userId: string;
  meetingStartIso: string | null;
}) {
  const { userId, meetingStartIso } = props;
  const [trip, setTrip] = useState<ActiveTripSummary | null>(null);

  useEffect(() => {
    const day = dateStrFromIso(meetingStartIso);
    if (!day || !userId) {
      setTrip(null);
      return;
    }

    void (async () => {
      const { data } = await supabase
        .from('trips')
        .select('id, name, start_date, end_date')
        .eq('user_id', userId)
        .lte('start_date', day)
        .gte('end_date', day)
        .order('start_date', { ascending: true })
        .limit(1)
        .maybeSingle();
      setTrip((data as ActiveTripSummary) || null);
    })();
  }, [userId, meetingStartIso]);

  if (!trip) return null;

  return (
    <PillReveal label="On this trip" align="start">
      <div className="job-meetings-popover">
        <p className="job-meetings-popover-empty" style={{ marginBottom: 8 }}>
          This meeting falls during <strong>{trip.name}</strong>{
          tripDate(trip.start_date) || tripDate(trip.end_date)
            ? ` (${[tripDate(trip.start_date), tripDate(trip.end_date)].filter(Boolean).join(' – ')})`
            : ''}.
        </p>
        <DesktopContextLink
          href={`/travel/${trip.id}`}
          className="task-conn-node task-conn-node-meeting"
          style={{ textDecoration: 'none' }}
        >
          <span className="task-conn-kind">Trip</span>
          <span className="task-conn-title">{trip.name}</span>
          <span className="task-conn-meta mono">Open itinerary →</span>
        </DesktopContextLink>
      </div>
    </PillReveal>
  );
}
