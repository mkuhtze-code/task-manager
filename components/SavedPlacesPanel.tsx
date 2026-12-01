'use client';

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { validateSavedPlaceDraft, type SavedPlace } from '@/lib/capture/savedPlaces';

export default function SavedPlacesPanel({ userId }: { userId: string | null }) {
  const [places, setPlaces] = useState<SavedPlace[]>([]);
  const [loading, setLoading] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [keywords, setKeywords] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    if (!userId) {
      setPlaces([]);
      return;
    }
    setLoading(true);
    const { data, error } = await supabase
      .from('saved_places')
      .select('id,user_id,name,keywords,note,created_at,updated_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (error) setMessage('Saved places could not be loaded. Try again.');
    else setPlaces((data ?? []) as SavedPlace[]);
    setLoading(false);
  }, [userId]);

  useEffect(() => { void load(); }, [load]);

  function beginEdit(place: SavedPlace) {
    setEditingId(place.id);
    setName(place.name);
    setKeywords(place.keywords.join(', '));
    setNote(place.note ?? '');
    setMessage('');
  }

  async function saveEdit() {
    if (!userId || !editingId) return;
    let draft;
    try {
      draft = validateSavedPlaceDraft({ name, keywords: keywords.split(','), note });
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Check the place name.');
      return;
    }
    setBusy(true);
    setMessage('');
    const { error } = await supabase.from('saved_places').update({
      name: draft.name,
      keywords: draft.keywords,
      note: draft.note,
      updated_at: new Date().toISOString(),
    }).eq('id', editingId).eq('user_id', userId);
    setBusy(false);
    if (error) {
      setMessage('Place could not be saved. Check that its name is unique, then retry.');
      return;
    }
    setEditingId(null);
    setMessage('Place saved.');
    await load();
  }

  async function deletePlace(place: SavedPlace) {
    if (!userId || busy) return;
    setBusy(true);
    setMessage('');
    const { error } = await supabase.from('saved_places').delete()
      .eq('id', place.id).eq('user_id', userId);
    setBusy(false);
    if (error) {
      setMessage('Place could not be deleted. Try again.');
      return;
    }
    setPlaces((current) => current.filter((item) => item.id !== place.id));
    if (editingId === place.id) setEditingId(null);
    setMessage('Place deleted.');
  }

  return (
    <section className="settings-panel" aria-labelledby="saved-places-title">
      <div className="settings-panel-title" id="saved-places-title">Saved Places</div>
      <p className="settings-help">Places you explicitly save from Capture. Names and keywords help match later captures; no location is inferred or added automatically.</p>
      {message && <p className="settings-status" role="status">{message}</p>}
      {!userId ? <p className="settings-help">Sign in to manage saved places.</p> : loading ? (
        <p className="settings-help">Loading saved places…</p>
      ) : places.length === 0 ? (
        <p className="settings-help">No saved places yet. Save one when Capture asks “Save as a place?”.</p>
      ) : (
        <ul className="settings-check-list">
          {places.map((place) => (
            <li key={place.id} className="settings-check-row" style={{ display: 'block', padding: '12px 0' }}>
              {editingId === place.id ? (
                <div className="settings-stack" style={{ display: 'grid', gap: 8, width: '100%' }}>
                  <label className="settings-label" htmlFor={`saved-place-name-${place.id}`}>Name</label>
                  <input id={`saved-place-name-${place.id}`} value={name} onChange={(event) => setName(event.target.value)} maxLength={120} required />
                  <label className="settings-label" htmlFor={`saved-place-keywords-${place.id}`}>Keywords (optional, comma-separated)</label>
                  <input id={`saved-place-keywords-${place.id}`} value={keywords} onChange={(event) => setKeywords(event.target.value)} />
                  <label className="settings-label" htmlFor={`saved-place-note-${place.id}`}>Note (optional)</label>
                  <textarea id={`saved-place-note-${place.id}`} value={note} onChange={(event) => setNote(event.target.value)} rows={2} />
                  <div className="settings-row">
                    <button className="btn btn-steel" onClick={() => void saveEdit()} disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>
                    <button className="btn btn-ghost" onClick={() => setEditingId(null)} disabled={busy}>Cancel</button>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, width: '100%' }}>
                  <div style={{ minWidth: 0 }}>
                    <strong>{place.name}</strong>
                    {place.keywords.length > 0 && <p className="settings-hint">Keywords: {place.keywords.join(', ')}</p>}
                    {place.note && <p className="settings-hint">{place.note}</p>}
                  </div>
                  <div className="settings-row">
                    <button className="btn btn-ghost" onClick={() => beginEdit(place)} disabled={busy}>Rename / edit</button>
                    <button className="btn btn-ghost" onClick={() => void deletePlace(place)} disabled={busy} aria-label={`Delete ${place.name}`}>Delete</button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
