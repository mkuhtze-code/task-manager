'use client';
import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import SheetDismiss from '@/components/instrument/nav/SheetDismiss';

import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import LocationAutocomplete from '@/components/LocationAutocomplete';
import { TrashIcon } from '@/components/icons';
import { HoldToConfirm } from '@/lib/ui/motion';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import { cacheTravelDayActivities, queueTravelMutation } from '@/lib/travel/travelOffline';
import { flushSyncQueue } from '@/lib/offline';

type LibraryItem = {
  id: string;
  trip_id: string;
  name: string;
  location_text: string | null;
  lat: number | null;
  lng: number | null;
  notes: string | null;
};

type Props = {
  tripId: string;
  tripName: string;
  tripDays: { id: string; date: string }[];
  onClose: () => void;
  onScheduled: (tripDayId: string) => void;
};

function fmtDayLabel(dateStr: string): { weekday: string; date: string } {
  const [y, m, d] = dateStr.split('-').map((n) => parseInt(n, 10));
  const dt = new Date(y, m - 1, d);
  return {
    weekday: dt.toLocaleDateString(undefined, { weekday: 'short' }),
    date: dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
  };
}

// The trip's "big basket of goodies" — things we might want to do, held
// without any decision about when. Deliberately loose: no dates, times,
// estimates or status on a Library item; those only appear once it is
// scheduled into an activity (which copies name/location/coords and keeps
// library_item_id as pure provenance).
export default function LibrarySheet({ tripId, tripName, tripDays, onClose, onScheduled }: Props) {
  const dialogRef = useDialogA11y(onClose);
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [mode, setMode] = useState<'list' | 'add' | 'edit' | 'schedule' | 'places'>('list');
  const [editing, setEditing] = useState<LibraryItem | null>(null);
  const [scheduling, setScheduling] = useState<LibraryItem | null>(null);

  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // The prediction text picked in the places-only flow, needed by the
  // place-details callback that fires after it.
  const placesNameRef = useRef('');

  useEffect(() => {
    loadItems();
  }, [tripId]);

  async function loadItems() {
    setLoadError('');
    const { data, error: loadFailure } = await supabase
      .from('trip_library_items')
      .select('*')
      .eq('trip_id', tripId)
      .order('created_at', { ascending: true });
    if (loadFailure) {
      console.error('Library load failed', loadFailure);
      setLoadError('Could not load this library. Check your connection and try again.');
    } else {
      setItems(data || []);
    }
    setLoading(false);
  }

  function resetForm() {
    setName('');
    setLocation('');
    setCoords(null);
    setNotes('');
    setError('');
  }

  function showList() {
    setNotice('');
    setMode('list');
  }

  function openAdd() {
    resetForm();
    setNotice('');
    setMode('add');
  }

  function openPlaces() {
    setLocation('');
    setCoords(null);
    setError('');
    setNotice('');
    placesNameRef.current = '';
    setMode('places');
  }

  function openEdit(item: LibraryItem) {
    setNotice('');
    setEditing(item);
    setName(item.name);
    setLocation(item.location_text || '');
    setCoords(item.lat != null && item.lng != null ? { lat: item.lat, lng: item.lng } : null);
    setNotes(item.notes || '');
    setError('');
    setMode('edit');
  }

  function openSchedule(item: LibraryItem) {
    setScheduling(item);
    setError('');
    setNotice('');
    setMode('schedule');
  }

  // Auto-fill the name from a picked place only when the user hasn't typed
  // one themselves — searching for the location must never clobber a name
  // they deliberately wrote.
  function handlePlacePicked(text: string) {
    if (!name.trim()) setName(text);
  }

  async function saveItem() {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Give it a name');
      return;
    }
    setError('');
    setSaving(true);
    const { data: { user } } = await supabase.auth.getUser();
    const payload = {
      name: trimmedName,
      location_text: location.trim() || null,
      lat: coords?.lat ?? null,
      lng: coords?.lng ?? null,
      notes: notes.trim() || null,
    };
    const result = editing
      ? await supabase.from('trip_library_items').update(payload).eq('id', editing.id)
      : await supabase.from('trip_library_items').insert({ trip_id: tripId, user_id: user?.id, ...payload });
    setSaving(false);
    if (result.error) {
      console.error('Library save failed', result.error);
      setError('Could not save this library item. Try again.');
      return;
    }
    setEditing(null);
    resetForm();
    setNotice('Saved');
    setMode('list');
    await loadItems();
  }

  async function savePlacesItem(nameText: string, address: string, lat: number | null, lng: number | null) {
    setSaving(true);
    const { data: { user } } = await supabase.auth.getUser();
    const { error } = await supabase.from('trip_library_items').insert({
      trip_id: tripId,
      user_id: user?.id,
      name: nameText.trim() || location.trim() || 'Unnamed place',
      location_text: address || null,
      lat,
      lng,
      notes: null,
    });
    setSaving(false);
    if (error) {
      console.error('Library place save failed', error);
      setError('Could not save this place. Try again.');
      return;
    }
    placesNameRef.current = '';
    setLocation('');
    setCoords(null);
    setError('');
    setNotice('Saved');
    setMode('list');
    await loadItems();
  }

  async function deleteEditingItem(confirmed = false) {
    if (!editing) return;
    if (!confirmed && !confirm(`Delete "${editing.name}" from the library? It can't be undone.`)) return;
    const { error } = await supabase.from('trip_library_items').delete().eq('id', editing.id);
    if (error) {
      console.error('Library delete failed', error);
      setError('Could not delete this library item. Try again.');
      return;
    }
    setEditing(null);
    resetForm();
    setNotice('Deleted');
    setMode('list');
    await loadItems();
  }

  async function scheduleForDay(item: LibraryItem, dayId: string) {
    setSaving(true);
    setError('');
    const { data: { user } } = await supabase.auth.getUser();
    if (!user?.id) {
      setSaving(false);
      setError('Sign in before scheduling this stop.');
      return;
    }
    const { data: existingRows, error: readError } = await supabase
      .from('activities')
      .select('*')
      .eq('trip_day_id', dayId)
      .neq('status', 'done')
      .order('order_index', { ascending: true });
    if (readError || !existingRows) {
      setSaving(false);
      setError('Could not load this day to schedule the stop.');
      return;
    }
    const orderIndex = existingRows.reduce((max, row) => Math.max(max, row.order_index ?? -1), -1) + 1;
    const created = {
      id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => { const value = Math.floor(Math.random() * 16); return (char === 'x' ? value : (value & 0x3) | 0x8).toString(16); }),
      user_id: user.id,
      trip_day_id: dayId,
      text: item.name,
      activity_type: 'stop',
      estimate_mins: 30,
      drive_mins_to_next: 0,
      location_text: item.location_text,
      lat: item.lat,
      lng: item.lng,
      order_index: orderIndex,
      status: 'pending',
      time_type: 'flexible',
      fixed_time: null,
      route_polyline: null,
      library_item_id: item.id,
    };
    queueTravelMutation(user.id, 'upsert', created);
    cacheTravelDayActivities(user.id, tripId, dayId, [...existingRows, created] as unknown as Array<Record<string, unknown>>);
    const sync = await flushSyncQueue(user.id);
    if (sync.failed > 0) {
      // The local cache and queued create are authoritative until replay succeeds.
      setSaving(false);
      onScheduled(dayId);
      return;
    }
    onScheduled(dayId);
  }

  const addEditForm = (
    <>
      <label className="settings-label" htmlFor="library-name">Name</label>
      <input
        id="library-name"
        type="text"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="e.g. Tony's Italian"
        autoFocus
      />
      <label className="settings-label" htmlFor="library-location">Location (optional)</label>
      <LocationAutocomplete
        id="library-location"
        aria-label="Location (optional)"
        value={location}
        placeholder="Location (optional)"
        onChange={setLocation}
        onPlacePicked={(p) => handlePlacePicked(p.text)}
        onPlaceSelected={(result) => {
          setLocation(result.formattedAddress);
          setCoords({ lat: result.lat, lng: result.lng });
        }}
      />
      {location.length > 0 && !coords && (
        <p style={{ fontSize: 11, color: 'var(--ink-muted)', margin: 0 }}>
          Pick a suggestion so it can anchor routing later.
        </p>
      )}
      <label className="settings-label" htmlFor="library-notes">Notes</label>
      <input id="library-notes" type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" />
      {error && <p role="alert" style={{ color: 'var(--danger)', fontSize: 12, margin: 0 }}>{error}</p>}
      <button type="button" className="btn btn-steel" onClick={saveItem} disabled={saving}>
        {saving ? 'Saving…' : editing ? 'Save' : 'Save to library'}
      </button>
      <button type="button" className="btn-text ux-button ux-button--quiet" onClick={() => { setEditing(null); showList(); }}>Cancel</button>
    </>
  );

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div ref={dialogRef} className="capture-sheet task-detail-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Library">
        {mode === 'list' && (
          <>
            <div className="task-detail-header">
              <div className="settings-panel-title">Library</div>
              <SheetDismiss onDismiss={onClose} label="Close" />
            </div>
            <p className="settings-help">Ideas for {tripName}.</p>
            {notice ? <p className="settings-status" role="status">{notice}</p> : null}

            {loading ? (
              <InstrumentLoadingState label="Loading library" variant="panel" rows={3} />
            ) : loadError ? (
              <div role="alert">
                <p className="settings-status">{loadError}</p>
                <button type="button" className="btn btn-ghost" onClick={() => void loadItems()}>Retry</button>
              </div>
            ) : items.length === 0 ? (
              <div className="empty-state">
                <div className="empty-state-title">Save places and things you might want to do on this trip.</div>
                <div className="empty-state-sub">
                  No dates, no decisions — just ideas you can schedule onto a day later.
                </div>
                <div className="library-actions">
                  <button type="button" className="btn btn-steel" onClick={openAdd}>+ Add to library</button>
                  <button type="button" className="btn btn-ghost" onClick={openPlaces}>Search places</button>
                </div>
              </div>
            ) : (
              <>
                <div className="library-list">
                  {items.map((item) => (
                    <div key={item.id} className="library-row">
                      <button type="button" className="library-row-open" onClick={() => openEdit(item)}>
                        <span className="library-row-title">{item.name}</span>
                        {item.location_text && <span className="library-row-meta">{item.location_text}</span>}
                      </button>
                      <button type="button" className="btn-text" onClick={() => openSchedule(item)}>Schedule</button>
                    </div>
                  ))}
                </div>
                <div className="library-actions">
                  <button type="button" className="btn btn-ghost" onClick={openAdd}>+ Add to library</button>
                  <button type="button" className="btn btn-ghost" onClick={openPlaces}>Search places</button>
                </div>
              </>
            )}
          </>
        )}

        {mode === 'places' && (
          <>
            <div className="task-detail-header">
              <div className="settings-panel-title">Search places</div>
              <SheetDismiss onDismiss={onClose} label="Close" />
            </div>
            <p className="settings-help">Pick a place to save it to the library.</p>
            <label className="settings-label" htmlFor="library-places">Search places</label>
            <LocationAutocomplete
              id="library-places"
              aria-label="Search places"
              value={location}
              placeholder="Search places"
              onChange={setLocation}
              onPlacePicked={(p) => { placesNameRef.current = p.text; }}
              onPlaceSelected={(result) =>
                savePlacesItem(placesNameRef.current, result.formattedAddress, result.lat, result.lng)
              }
            />
            {saving ? <p role="status" style={{ fontSize: 12, margin: 0 }}>Saving…</p> : null}
            {error && <p role="alert" style={{ color: 'var(--danger)', fontSize: 12, margin: 0 }}>{error}</p>}
            <button type="button" className="btn-text ux-button ux-button--quiet" onClick={() => showList()} disabled={saving}>Cancel</button>
          </>
        )}

        {(mode === 'add' || mode === 'edit') && (
          <>
            <div className="task-detail-header">
              <div className="settings-panel-title">{editing ? 'Library item' : 'Add to library'}</div>
              <SheetDismiss onDismiss={onClose} label="Close" />
            </div>
            {addEditForm}
            {mode === 'edit' && (
              <div className="detail-delete">
                <HoldToConfirm
                  className="btn btn-danger"
                  hint="Hold to delete"
                  onClickFallback={() => void deleteEditingItem()}
                  onConfirm={() => void deleteEditingItem(true)}
                >
                  <TrashIcon /> Delete from library
                </HoldToConfirm>
              </div>
            )}
          </>
        )}

        {mode === 'schedule' && scheduling && (
          <>
            <div className="task-detail-header">
              <div className="settings-panel-title">Schedule</div>
              <SheetDismiss onDismiss={onClose} label="Close" />
            </div>
            <p className="nearby-context">{scheduling.name} — which day?</p>
            <div className="day-toggle-row" style={{ flexWrap: 'wrap', width: '100%' }}>
              {tripDays.map((d) => {
                const label = fmtDayLabel(d.date);
                return (
                  <button
                    key={d.id}
                    type="button"
                    className="day-toggle-btn pill"
                    onClick={() => void scheduleForDay(scheduling, d.id)}
                    disabled={saving}
                  >
                    {label.weekday} {label.date}
                  </button>
                );
              })}
            </div>
            {saving ? <p role="status" style={{ fontSize: 12, margin: 0 }}>Saving…</p> : null}
            {error && <p role="alert" style={{ color: 'var(--danger)', fontSize: 12, margin: 0 }}>{error}</p>}
            <button type="button" className="btn-text ux-button ux-button--quiet" onClick={() => showList()} disabled={saving}>Cancel</button>
          </>
        )}
      </div>
    </div>
  );
}
