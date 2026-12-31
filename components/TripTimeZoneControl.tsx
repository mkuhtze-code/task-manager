'use client';

import { useState } from 'react';
import { authedPatch } from '@/lib/authedFetch';
import { COMMON_TIME_ZONES } from '@/lib/travel/commonTimeZones';



export default function TripTimeZoneControl(props: {
  tripId: string;
  timeZone: string;
  updatedAt: string;
  onSaved: (timeZone: string, updatedAt: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(props.timeZone);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    if (!value.trim() || value === props.timeZone || saving) {
      if (value === props.timeZone) setOpen(false);
      return;
    }
    setSaving(true);
    setError('');
    try {
      const result = await authedPatch(`/api/trips/${props.tripId}/timezone`, {
        timeZone: value.trim(),
        expectedUpdatedAt: props.updatedAt,
      });
      if (result?.error || !result?.verified || !result?.trip?.updated_at) {
        throw new Error(result?.error || 'The saved timezone could not be verified.');
      }
      props.onSaved(result.trip.time_zone, result.trip.updated_at);
      setOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The timezone could not be saved.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="trip-timezone-control">
      <button type="button" className="trip-timezone-trigger" onClick={() => { setValue(props.timeZone); setError(''); setOpen((current) => !current); }} aria-expanded={open} aria-label={`Trip clock: ${props.timeZone}. Times on this trip use ${props.timeZone}.`} title={`Times on this trip use ${props.timeZone}`}>
        <span className="trip-timezone-label">Trip clock</span>
        <span className="trip-timezone-value">{props.timeZone}</span>
      </button>
      {open && (
        <div className="trip-timezone-editor" role="group" aria-label="Trip timezone">
          <label htmlFor="trip-time-zone">Destination timezone</label>
          <input
            id="trip-time-zone"
            list="trip-time-zone-options"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="e.g. Pacific/Auckland"
            autoComplete="off"
          />
          <datalist id="trip-time-zone-options">
            {COMMON_TIME_ZONES.map((zone) => <option key={zone} value={zone} />)}
          </datalist>
          <p>Trip days and linked appointments use this local clock. Existing appointment instants are not changed.</p>
          {error ? <p className="trip-timezone-error" role="alert">{error}</p> : null}
          <div className="trip-timezone-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)} disabled={saving}>Cancel</button>
            <button type="button" className="btn btn-steel" onClick={() => void save()} disabled={saving || !value.trim()}>
              {saving ? 'Saving…' : 'Save timezone'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
