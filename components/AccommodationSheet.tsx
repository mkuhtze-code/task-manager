'use client';
import SheetDismiss from '@/components/instrument/nav/SheetDismiss';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import LocationAutocomplete from '@/components/LocationAutocomplete';
import { ChevronIcon, TrashIcon } from '@/components/icons';
import { HoldToConfirm } from '@/lib/ui/motion';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import { requestConfirm } from '@/lib/ui/confirm';

type Accommodation = {
  id: string;
  trip_id: string;
  location_text: string;
  lat: number | null;
  lng: number | null;
  check_in_date: string;
  check_out_date: string;
  arrival_time: string | null;
  departure_time: string | null;
};

function fmtDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map((n) => parseInt(n, 10));
  const date = new Date(y, m - 1, d);
  return Number.isNaN(date.getTime()) ? 'Date not set' : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function fmtClock(timeStr: string | null): string {
  if (!timeStr) return '';
  const [hStr, mStr] = timeStr.split(':');
  let h = parseInt(hStr, 10);
  const m = parseInt(mStr, 10);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return '';
  const ampm = h >= 12 ? 'p' : 'a';
  h = h % 12;
  if (h === 0) h = 12;
  return m === 0 ? `${h}${ampm}` : `${h}:${String(m).padStart(2, '0')}${ampm}`;
}

async function syncStayToDays(stay: {
  trip_id: string;
  location_text: string;
  lat: number | null;
  lng: number | null;
  check_in_date: string;
  check_out_date: string;
  arrival_time: string | null;
  departure_time: string | null;
}) {
  // Base location applies to every day of the stay.
  await supabase
    .from('trip_days')
    .update({
      base_location_text: stay.location_text,
      base_lat: stay.lat,
      base_lng: stay.lng,
    })
    .eq('trip_id', stay.trip_id)
    .gte('date', stay.check_in_date)
    .lte('date', stay.check_out_date);

  // Arrival time only overrides the check-in day's effective start.
  if (stay.arrival_time) {
    await supabase
      .from('trip_days')
      .update({ arrival_time: stay.arrival_time })
      .eq('trip_id', stay.trip_id)
      .eq('date', stay.check_in_date);
  }

  // Departure time only overrides the check-out day's effective end.
  if (stay.departure_time) {
    await supabase
      .from('trip_days')
      .update({ departure_time: stay.departure_time })
      .eq('trip_id', stay.trip_id)
      .eq('date', stay.check_out_date);
  }
}

export default function AccommodationSheet(props: {
  tripId: string;
  tripStartDate: string;
  tripEndDate: string;
  onClose: () => void;
  onSynced: () => void;
}) {
  const { tripId, tripStartDate, tripEndDate, onClose, onSynced } = props;
  const dialogRef = useDialogA11y(onClose);
  const [stays, setStays] = useState<Accommodation[]>([]);
  const [adding, setAdding] = useState(false);
  const [location, setLocation] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [checkIn, setCheckIn] = useState('');
  const [checkOut, setCheckOut] = useState('');
  const [arrivalTime, setArrivalTime] = useState('');
  const [departureTime, setDepartureTime] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [timesOpen, setTimesOpen] = useState(false);

  useEffect(() => {
    loadStays();
  }, [tripId]);

  async function loadStays() {
    const { data } = await supabase
      .from('accommodations')
      .select('*')
      .eq('trip_id', tripId)
      .order('check_in_date', { ascending: true });
    setStays(data || []);
  }

  async function saveStay() {
    setNotice('');
    if (location.trim().length === 0) {
      setError('Add a hotel or accommodation before saving.');
      return;
    }
    if (!checkIn || !checkOut) {
      setError('Pick a check-in date and a check-out date.');
      return;
    }
    if (checkOut < checkIn) {
      setError('Check-out must be on or after check-in.');
      return;
    }
    if (checkIn < tripStartDate || checkOut > tripEndDate) {
      setError('Keep the stay dates inside the trip dates.');
      return;
    }
    setError('');
    setSaving(true);

    const { data: { user } } = await supabase.auth.getUser();
    const { data: stay, error: insertError } = await supabase
      .from('accommodations')
      .insert({
        trip_id: tripId,
        user_id: user?.id,
        location_text: location.trim(),
        lat: coords?.lat ?? null,
        lng: coords?.lng ?? null,
        check_in_date: checkIn,
        check_out_date: checkOut,
        arrival_time: arrivalTime || null,
        departure_time: departureTime || null,
      })
      .select()
      .single();

    setSaving(false);
    if (insertError || !stay) {
      console.error('[accommodation] save failed', insertError?.message);
      setError('Could not save this stay. Try again.');
      return;
    }

    await syncStayToDays(stay);
    setLocation('');
    setCoords(null);
    setCheckIn('');
    setCheckOut('');
    setArrivalTime('');
    setDepartureTime('');
    setAdding(false);
    await loadStays();
    setNotice('Stay saved.');
    onSynced();
  }

  async function deleteStay(stay: Accommodation, confirmed = false) {
    if (!confirmed && !(await requestConfirm({ message: `Remove the stay at “${stay.location_text}” from this trip?`, title: 'Remove stay', confirmLabel: 'Remove stay', cancelLabel: 'Keep stay' }))) return;
    setError('');
    setNotice('');
    const { error: deleteError } = await supabase.from('accommodations').delete().eq('id', stay.id);
    if (deleteError) {
      console.error('[accommodation] delete failed', deleteError.message);
      setError('Could not remove this stay. Try again.');
      return;
    }
    await loadStays();
    setNotice('Stay removed.');
    onSynced();
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div ref={dialogRef} className="capture-sheet task-detail-sheet stay-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Stay">
        <div className="task-detail-header">
          <div className="settings-panel-title">Where you're staying</div>
          <SheetDismiss onDismiss={onClose} label="Close" />
        </div>

        {notice ? <p className="settings-saved" role="status">{notice}</p> : null}
        {stays.length === 0 && !adding && (
          <p className="settings-help">No stay added yet. Tap Add accommodation to save a hotel or base for this trip.</p>
        )}

        <div className="stay-list">
          {stays.map((s) => (
            <div key={s.id} className="stay-row">
              <div>
                <div className="stay-row-title">{s.location_text}</div>
                <div className="stay-row-meta">
                  {fmtDate(s.check_in_date)}{s.arrival_time ? ` at ${fmtClock(s.arrival_time)}` : ''}
                  {' – '}
                  {fmtDate(s.check_out_date)}{s.departure_time ? ` at ${fmtClock(s.departure_time)}` : ''}
                </div>
              </div>
              <HoldToConfirm className="icon-btn stay-row__remove" hint="Hold" onClickFallback={() => void deleteStay(s)} onConfirm={() => void deleteStay(s, true)} aria-label={`Remove stay at ${s.location_text}`}><TrashIcon /></HoldToConfirm>
            </div>
          ))}
        </div>

        {adding ? (
          <>
            <label className="settings-label" htmlFor="stay-location">Hotel or accommodation</label>
            <LocationAutocomplete
              id="stay-location"
              aria-label="Hotel or accommodation"
              value={location}
              placeholder="Hotel or accommodation"
              onChange={setLocation}
              onPlaceSelected={(result) => {
                setLocation(result.formattedAddress);
                setCoords({ lat: result.lat, lng: result.lng });
              }}
            />
            {location.length > 0 && !coords && (
              <p style={{ fontSize: 11, color: 'var(--ink-faint)', margin: 0 }}>
                Pick a suggestion so this can anchor drive-time calculations.
              </p>
            )}

            <div className="capture-row">
              <div style={{ flex: 1 }}>
                <label className="settings-label" htmlFor="stay-check-in">Check-in date</label>
                <input
                  id="stay-check-in"
                  type="date"
                  value={checkIn}
                  min={tripStartDate}
                  max={tripEndDate}
                  onChange={(e) => setCheckIn(e.target.value)}
                  style={{ width: '100%' }}
                />
              </div>
              <div style={{ flex: 1 }}>
                <label className="settings-label" htmlFor="stay-check-out">Check-out date</label>
                <input
                  id="stay-check-out"
                  type="date"
                  value={checkOut}
                  min={checkIn || tripStartDate}
                  max={tripEndDate}
                  onChange={(e) => setCheckOut(e.target.value)}
                  style={{ width: '100%' }}
                />
              </div>
            </div>

            <button
              type="button"
              className={timesOpen ? 'detail-reveal active' : 'detail-reveal'}
              onClick={() => setTimesOpen(!timesOpen)}
              aria-expanded={timesOpen}
            >
              <span>Set arrival &amp; departure times</span>
              <ChevronIcon size={14} />
            </button>
            {timesOpen && (
              <div className="capture-row">
                <div style={{ flex: 1 }}>
                  <label className="settings-label" htmlFor="stay-arrival">Arrival</label>
                  <input
                    id="stay-arrival"
                    type="time"
                    value={arrivalTime}
                    onChange={(e) => setArrivalTime(e.target.value)}
                    style={{ width: '100%' }}
                  />
                </div>
                <div style={{ flex: 1 }}>
                  <label className="settings-label" htmlFor="stay-departure">Departure</label>
                  <input
                    id="stay-departure"
                    type="time"
                    value={departureTime}
                    onChange={(e) => setDepartureTime(e.target.value)}
                    style={{ width: '100%' }}
                  />
                </div>
              </div>
            )}

            {error && <p role="alert" style={{ color: 'var(--danger)', fontSize: 12, margin: 0 }}>{error}</p>}
            <button className="btn btn-steel" onClick={saveStay} disabled={saving}>
              {saving ? 'Saving…' : 'Save stay'}
            </button>
            <button className="btn-text" onClick={() => { setAdding(false); setError(''); }}>Cancel</button>
          </>
        ) : (
          <button
            className="btn btn-ghost"
            onClick={() => {
              setCheckIn(tripStartDate);
              setCheckOut(tripEndDate);
              setAdding(true);
            }}
          >
            + Add accommodation
          </button>
        )}
      </div>
    </div>
  );
}
