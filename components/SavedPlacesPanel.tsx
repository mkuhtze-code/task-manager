'use client';

import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { validateSavedPlaceDraft, type SavedPlace } from '@/lib/capture/savedPlaces';
import LocationAutocomplete from '@/components/LocationAutocomplete';
import { TrashIcon } from '@/components/icons';
import { HoldToConfirm } from '@/lib/ui/motion';
import { requestConfirm } from '@/lib/ui/confirm';

type LocationKind = 'project' | 'supplier' | 'depot' | 'other';
const KIND_LABEL: Record<LocationKind, string> = {
  project: 'Project site',
  supplier: 'Supplier',
  depot: 'Depot',
  other: 'Other',
};

export default function SavedPlacesPanel({ userId }: { userId: string | null }) {
  const [places, setPlaces] = useState<SavedPlace[]>([]);
  const [loading, setLoading] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [keywords, setKeywords] = useState('');
  const [note, setNote] = useState('');
  const [locationKind, setLocationKind] = useState<LocationKind>('other');
  const [locationText, setLocationText] = useState('');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [providerPlaceId, setProviderPlaceId] = useState<string | null>(null);
  const selectedAddressRef = useRef('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    if (!userId) { setPlaces([]); return; }
    setLoading(true);
    const { data, error } = await supabase.from('saved_places')
      .select('id,user_id,name,keywords,note,location_kind,location_text,lat,lng,provider_place_id,location_verified_at,created_at,updated_at')
      .eq('user_id', userId).order('created_at', { ascending: false });
    if (error) setMessage('Saved places could not be loaded. Try again.');
    else setPlaces((data ?? []) as SavedPlace[]);
    setLoading(false);
  }, [userId]);

  useEffect(() => { void load(); }, [load]);

  function resetForm() {
    setEditingId(null); setCreating(false); setName(''); setKeywords(''); setNote('');
    setLocationKind('other'); setLocationText(''); setCoords(null); setProviderPlaceId(null);
    selectedAddressRef.current = '';
  }

  function beginCreate() {
    resetForm(); setCreating(true); setMessage('');
  }

  function beginEdit(place: SavedPlace) {
    setCreating(false); setEditingId(place.id); setName(place.name);
    setKeywords(place.keywords.join(', ')); setNote(place.note ?? '');
    setLocationKind(place.location_kind ?? 'other');
    setLocationText(place.location_text ?? ''); setCoords(place.lat != null && place.lng != null ? { lat: place.lat, lng: place.lng } : null);
    setProviderPlaceId(place.provider_place_id ?? null); selectedAddressRef.current = place.location_text ?? '';
    setMessage('');
  }

  async function savePlace() {
    if (!userId || (!editingId && !creating)) return;
    let draft;
    try { draft = validateSavedPlaceDraft({ name, keywords: keywords.split(','), note }); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Check the place name.'); return; }
    setBusy(true); setMessage('');
    const payload = {
      name: draft.name, keywords: draft.keywords, note: draft.note, location_kind: locationKind,
      location_text: locationText.trim() || null, lat: coords?.lat ?? null, lng: coords?.lng ?? null,
      provider_place_id: coords ? providerPlaceId : null,
      location_verified_at: coords ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    };
    const result = editingId
      ? await supabase.from('saved_places').update(payload).eq('id', editingId).eq('user_id', userId)
      : await supabase.from('saved_places').insert({ ...payload, user_id: userId });
    setBusy(false);
    if (result.error) { setMessage('Place could not be saved. Check that its name is unique, then retry.'); return; }
    resetForm(); setMessage('Saved'); await load();
  }

  async function deletePlace(place: SavedPlace, confirmed = false) {
    if (!userId || busy) return;
    if (!confirmed && !(await requestConfirm({ message: `Delete saved place "${place.name}"? This cannot be undone.`, title: 'Delete saved place', confirmLabel: 'Delete place', cancelLabel: 'Keep place' }))) return;
    setBusy(true); setMessage('');
    const { error } = await supabase.from('saved_places').delete().eq('id', place.id).eq('user_id', userId);
    setBusy(false);
    if (error) { setMessage('Place could not be deleted. Try again.'); return; }
    setPlaces((current) => current.filter((item) => item.id !== place.id));
    if (editingId === place.id) resetForm();
    setMessage('Place deleted.');
  }

  const formOpen = creating || editingId !== null;
  return (
    <section className="settings-panel" aria-labelledby="saved-places-title">
      <div className="settings-panel-title" id="saved-places-title">Saved Places</div>
      <p className="settings-help">Reusable destinations for project sites, suppliers and regular stops. Coordinates are stored only after you select and confirm a place.</p>
      {message && <p className="settings-status" role={/^Could/.test(message) ? 'alert' : 'status'}>{message}</p>}
      {!userId ? <p className="settings-help">Sign in to manage saved places.</p> : loading ? (
        <InstrumentLoadingState label="Loading saved places" variant="panel" rows={2} />
      ) : places.length === 0 && !formOpen ? (
        <p className="settings-help">No saved destinations yet. Choose Add destination to save a regular site, supplier or depot.</p>
      ) : (
        <ul className="settings-check-list">
          {places.map((place) => (
            <li key={place.id} className="settings-check-row" style={{ display: 'block', padding: '12px 0' }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, width: '100%' }}>
                <div style={{ minWidth: 0 }}>
                  <strong>{place.name}</strong>
                  <p className="settings-hint">{KIND_LABEL[place.location_kind ?? 'other'] ?? KIND_LABEL.other} · {place.lat != null && place.lng != null ? 'Located' : 'Address not confirmed'}</p>
                  {place.location_text && <p className="settings-hint">{place.location_text}</p>}
                  {place.keywords.length > 0 && <p className="settings-hint">Keywords: {place.keywords.join(', ')}</p>}
                  {place.note && <p className="settings-hint">{place.note}</p>}
                </div>
                <div className="settings-row">
                  <button className="btn btn-ghost" onClick={() => beginEdit(place)} disabled={busy}>Edit</button>
                  <HoldToConfirm className="btn btn-danger prefs-danger-compact" hint="Hold" onClickFallback={() => void deletePlace(place)} onConfirm={() => void deletePlace(place, true)} disabled={busy} aria-label={`Delete ${place.name}`}><TrashIcon size={14} /> Delete</HoldToConfirm>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {formOpen && (
        <div className="settings-stack" style={{ display: 'grid', gap: 8, width: '100%', marginTop: 12 }}>
          <label className="settings-label" htmlFor="saved-place-name">Name</label>
          <input id="saved-place-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={120} required />
          <label className="settings-label" htmlFor="saved-place-kind">Destination type</label>
          <select id="saved-place-kind" value={locationKind} onChange={(event) => setLocationKind(event.target.value as LocationKind)}>
            <option value="project">Project site</option><option value="supplier">Supplier</option><option value="depot">Depot</option><option value="other">Other</option>
          </select>
          <label className="settings-label" htmlFor="saved-place-location">Address or place</label>
          <LocationAutocomplete
            id="saved-place-location" value={locationText} placeholder="Find a confirmed destination"
            onChange={(text) => { setLocationText(text); if (text !== selectedAddressRef.current) { setCoords(null); setProviderPlaceId(null); } }}
            onPlacePicked={(place) => { setCoords(null); setProviderPlaceId(place.placeId); selectedAddressRef.current = ''; }}
            onPlaceSelected={(place) => { setLocationText(place.formattedAddress); selectedAddressRef.current = place.formattedAddress; setCoords({ lat: place.lat, lng: place.lng }); }}
            hint={coords ? 'Coordinates confirmed from the selected place.' : 'Text can be saved without coordinates; route planning will treat it as unlocated.'}
          />
          <label className="settings-label" htmlFor="saved-place-keywords">Keywords (optional, comma-separated)</label>
          <input id="saved-place-keywords" value={keywords} onChange={(event) => setKeywords(event.target.value)} />
          <label className="settings-label" htmlFor="saved-place-note">Note (optional)</label>
          <textarea id="saved-place-note" value={note} onChange={(event) => setNote(event.target.value)} rows={2} />
          <div className="settings-row">
            <button className="btn btn-steel" onClick={() => void savePlace()} disabled={busy}>{busy ? 'Saving…' : 'Save destination'}</button>
            <button className="btn btn-ghost" onClick={resetForm} disabled={busy}>Discard changes</button>
          </div>
        </div>
      )}
      {!formOpen && userId && (
        <div className="settings-row" style={{ marginTop: 12 }}>
          <button className="btn btn-steel" onClick={beginCreate} disabled={busy}>Add destination</button>
        </div>
      )}
    </section>
  );
}
