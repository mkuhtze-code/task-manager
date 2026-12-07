'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import DesktopContextLink from '@/components/DesktopContextLink';
import { supabase } from '@/lib/supabaseClient';
import { presenceLabel } from '@/lib/travelStopTypes';
import type { JobSiteDayRow } from '@/lib/travelPresence';

/**
 * Lists Travel work stops linked to this job (activities.job_id).
 * Every activity and trip query is scoped to the authenticated owner.
 */
export default function JobSiteDays(props: { jobId: string; userId: string }) {
  const { jobId, userId } = props;
  const [rows, setRows] = useState<JobSiteDayRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestRef.current;
    setLoading(true);
    setError(null);

    const { data: acts, error: activityError } = await supabase
      .from('activities')
      .select('id, text, presence, status, trip_day_id, job_id')
      .eq('job_id', jobId)
      .eq('user_id', userId)
      .order('trip_day_id', { ascending: false })
      .limit(40);

    if (requestId !== requestRef.current) return;
    if (activityError) {
      setRows([]);
      setError("Site activity couldn't load. Try again.");
      setLoading(false);
      return;
    }

    if (!acts?.length) {
      setRows([]);
      setLoading(false);
      return;
    }

    const dayIds = [...new Set(acts.map((activity) => activity.trip_day_id).filter(Boolean))] as string[];
    if (dayIds.length === 0) {
      setRows([]);
      setLoading(false);
      return;
    }

    const { data: days, error: daysError } = await supabase
      .from('trip_days')
      .select('id, date, trip_id')
      .in('id', dayIds);

    if (requestId !== requestRef.current) return;
    if (daysError) {
      setRows([]);
      setError("Travel dates couldn't load. Try again.");
      setLoading(false);
      return;
    }

    const tripIds = [...new Set((days || []).map((day) => day.trip_id).filter(Boolean))] as string[];
    if (tripIds.length === 0) {
      setRows([]);
      setLoading(false);
      return;
    }

    const { data: trips, error: tripsError } = await supabase
      .from('trips')
      .select('id, name')
      .eq('user_id', userId)
      .in('id', tripIds);

    if (requestId !== requestRef.current) return;
    if (tripsError) {
      setRows([]);
      setError("Travel details couldn't load. Try again.");
      setLoading(false);
      return;
    }

    const dayById = new Map((days || []).map((day) => [day.id, day]));
    const tripById = new Map((trips || []).map((trip) => [trip.id, trip]));
    const mapped: JobSiteDayRow[] = [];

    for (const activity of acts) {
      if (!activity.trip_day_id) continue;
      const day = dayById.get(activity.trip_day_id);
      if (!day) continue;
      const trip = tripById.get(day.trip_id);
      if (!trip) continue;

      mapped.push({
        activityId: activity.id,
        tripId: trip.id,
        tripName: trip.name,
        tripDayId: day.id,
        date: day.date,
        stopText: activity.text || 'Site',
        presence: activity.presence,
        status: activity.status || 'pending',
      });
    }

    mapped.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    setRows(mapped);
    setLoading(false);
  }, [jobId, userId]);

  useEffect(() => {
    void load();
    return () => {
      requestRef.current += 1;
    };
  }, [load]);

  function fmtDate(dateStr: string): string {
    const [y, m, d] = dateStr.split('-').map((n) => parseInt(n, 10));
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
  }

  if (loading) {
    return (
      <p style={{ fontSize: 13, color: 'var(--ink-muted)', margin: '8px 0' }}>Loading site days…</p>
    );
  }

  if (error) {
    return (
      <div className="ins-detail-state ins-detail-state--error" role="alert">
        <span>{error}</span>
        <button type="button" className="meeting-pill meeting-pill--quiet" onClick={() => void load()}>
          Retry
        </button>
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <p style={{ fontSize: 13, color: 'var(--ink-muted)', margin: '8px 0', lineHeight: 1.4 }}>
        No Travel site stops linked yet. On a trip, add a <strong>Work site</strong> stop and
        link this job.
      </p>
    );
  }

  return (
    <div className="job-site-days">
      <div className="job-group-label">Site days · {rows.length}</div>
      <ul className="job-site-days-list">
        {rows.map((row) => (
          <li key={row.activityId} className="job-site-day-row">
            <DesktopContextLink href={`/travel/${row.tripId}`} className="job-site-day-link">
              <span className="job-site-day-date mono">{fmtDate(row.date)}</span>
              <span className="job-site-day-body">
                <span className="job-site-day-title">{row.stopText}</span>
                <span className="job-site-day-meta">
                  {row.tripName}
                  {row.presence ? ` · ${presenceLabel(row.presence)}` : ''}
                  {row.status === 'done' ? ' · done' : ''}
                </span>
              </span>
            </DesktopContextLink>
          </li>
        ))}
      </ul>
    </div>
  );
}
