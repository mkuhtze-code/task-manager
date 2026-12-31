'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabaseClient';
import { shouldOfferMakeTrip } from '@/lib/mobility/eventTravel';
import { validTimeZone, deviceTimeZone } from '@/lib/travel/commonTimeZones';
import './EventTripActions.css';

type TripOption = { id: string; name: string; start_date: string; end_date: string };

function localDateKey(date: Date, timeZone?: string): string {
  const zone = validTimeZone(timeZone);
  if (zone) {
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
    } catch { /* fall through to the device clock */ }
  }
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function dateRangeKeys(startDate: string, endDate: string): string[] {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startDate);
  if (!match) return [startDate];
  const start = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const target = new Date(start);
  const endMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(endDate);
  if (endMatch) target.setFullYear(Number(endMatch[1]), Number(endMatch[2]) - 1, Number(endMatch[3]));
  const keys: string[] = [];
  for (let i = 0; i < 60 && start <= target; i += 1) {
    keys.push(localDateKey(start));
    start.setDate(start.getDate() + 1);
  }
  return keys.length ? keys : [startDate];
}

/**
 * The owner links an event to a trip, or starts a trip when the event is
 * multi-day or the day has several stops. Nothing creates a trip by itself.
 */
export default function EventTripActions({
  userId,
  title,
  startAt,
  endAt,
  tripId = null,
  tripName: initialTripName = null,
  sameDayStopCount = 0,
  offerMakeTrip,
  onLinkTrip,
  timeZone,
}: {
  userId: string;
  title: string;
  startAt: string | null;
  endAt?: string | null;
  tripId?: string | null;
  tripName?: string | null;
  sameDayStopCount?: number;
  offerMakeTrip?: boolean;
  onLinkTrip: (tripId: string | null) => Promise<boolean>;
  timeZone?: string;
}) {
  const [trips, setTrips] = useState<TripOption[]>([]);
  const [linkedTripId, setLinkedTripId] = useState<string | null>(tripId);
  const [linkedName, setLinkedName] = useState<string | null>(initialTripName);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setLinkedTripId(tripId);
    setLinkedName(initialTripName);
  }, [tripId, initialTripName]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void supabase
      .from('trips')
      .select('id, name, start_date, end_date')
      .eq('user_id', userId)
      .order('start_date', { ascending: true })
      .then(({ data }) => {
        if (cancelled) return;
        setTrips((data as TripOption[]) ?? []);
      });
    return () => { cancelled = true; };
  }, [userId]);

  const eventStart = startAt ? localDateKey(new Date(startAt), timeZone) : null;
  const eventEnd = endAt ? localDateKey(new Date(endAt), timeZone) : eventStart;
  const matchingTrips = useMemo(() => {
    if (!eventStart) return trips;
    const last = eventEnd && eventEnd >= eventStart ? eventEnd : eventStart;
    return trips.filter(
      (trip) => trip.id === linkedTripId || (trip.start_date <= last && trip.end_date >= eventStart),
    );
  }, [trips, eventStart, eventEnd, linkedTripId]);
  const linkedTrip = useMemo(
    () => trips.find((trip) => trip.id === linkedTripId) ?? null,
    [trips, linkedTripId],
  );
  const shownName = linkedTrip?.name ?? linkedName;
  const showMakeTrip = offerMakeTrip ?? shouldOfferMakeTrip({ startAt, endAt: endAt ?? null, sameDayStopCount, timeZone });

  async function linkTo(trip: TripOption) {
    setBusy(true);
    setError('');
    try {
      const ok = await onLinkTrip(trip.id);
      if (ok) {
        setLinkedTripId(trip.id);
        setLinkedName(trip.name);
        setOpen(false);
      } else {
        setError('Could not link this event to the trip.');
      }
    } catch {
      setError('Could not link this event to the trip.');
    } finally {
      setBusy(false);
    }
  }

  async function makeTrip() {
    if (!userId || !startAt) return;
    const tripZone = validTimeZone(timeZone) || deviceTimeZone();
    const startDate = localDateKey(new Date(startAt), timeZone);
    const endDate = endAt ? localDateKey(new Date(endAt), timeZone) : startDate;
    const safeEnd = endDate < startDate ? startDate : endDate;
    const name = title.trim() || 'Trip';
    setBusy(true);
    setError('');
    try {
      const { data: tripRow, error: tripError } = await supabase
        .from('trips')
        .insert({ user_id: userId, name, start_date: startDate, end_date: safeEnd, intent: 'work', time_zone: tripZone })
        .select('id, name, start_date, end_date')
        .single();
      if (tripError || !tripRow) throw new Error(tripError?.message || 'Could not create the trip.');
      const days = dateRangeKeys(startDate, safeEnd).map((date) => ({
        trip_id: tripRow.id, date, day_start: '07:30', day_end: '17:00',
      }));
      const { error: daysError } = await supabase.from('trip_days').insert(days);
      if (daysError) throw new Error(daysError.message);
      const created = tripRow as TripOption;
      setTrips((current) => [...current.filter((trip) => trip.id !== created.id), created]);
      const ok = await onLinkTrip(created.id);
      if (!ok) throw new Error('The trip was made, but this event could not be linked to it.');
      setLinkedTripId(created.id);
      setLinkedName(created.name);
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not make the trip.');
    } finally {
      setBusy(false);
    }
  }

  if (!linkedTripId && !showMakeTrip && matchingTrips.length === 0) return null;

  if (linkedTripId) {
    return (
      <div className="event-trip-actions" data-testid="event-trip-actions">
        <p className="event-trip-actions__linked">
          In trip:{' '}
          <Link href={`/travel/${linkedTripId}`}>{shownName || 'Open trip'}</Link>
        </p>
        <div className="event-trip-actions__buttons">
          <button
            type="button"
            className="event-trip-actions__btn event-trip-actions__btn--quiet"
            onClick={() => setOpen((value) => !value)}
            disabled={busy}
          >
            {open ? 'Cancel' : 'Change trip'}
          </button>
        </div>
        {open ? tripList() : null}
        {error ? <p className="event-trip-actions__error" role="alert">{error}</p> : null}
      </div>
    );
  }

  function tripList() {
    if (matchingTrips.length === 0) {
      return <p className="event-trip-actions__note">No trips on this date.</p>;
    }
    return (
      <div className="event-trip-actions__list" role="group" aria-label="Choose a trip">
        {matchingTrips.map((trip) => (
          <button
            key={trip.id}
            type="button"
            className="event-trip-actions__option"
            disabled={busy || trip.id === linkedTripId}
            onClick={() => void linkTo(trip)}
          >
            {trip.name}
            <span className="event-trip-actions__note"> · {trip.start_date === trip.end_date ? trip.start_date : `${trip.start_date} – ${trip.end_date}`}</span>
          </button>
        ))}
      </div>
    );
  }

  return (
    <div className="event-trip-actions" data-testid="event-trip-actions">
      <div className="event-trip-actions__buttons">
        {matchingTrips.length > 0 ? (
          <button
            type="button"
            className="event-trip-actions__btn"
            onClick={() => setOpen((value) => !value)}
            disabled={busy}
            aria-expanded={open}
          >
            {open ? 'Cancel' : 'Add to trip'}
          </button>
        ) : null}
        {showMakeTrip ? (
          <button
            type="button"
            className="event-trip-actions__btn event-trip-actions__btn--quiet"
            onClick={() => void makeTrip()}
            disabled={busy || !startAt}
          >
            {busy ? 'Working…' : 'Make a trip'}
          </button>
        ) : null}
      </div>
      {open ? tripList() : null}
      {error ? <p className="event-trip-actions__error" role="alert">{error}</p> : null}
    </div>
  );
}
