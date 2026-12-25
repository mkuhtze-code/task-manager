'use client';

import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { useCallback, useEffect, useState } from 'react';
import { useAdminSession } from '../AdminContext';
import { apiUrl } from '@/lib/authedFetch';
import { HoldToConfirm } from '@/lib/ui/motion';
import { requestConfirm } from '@/lib/ui/confirm';

type Announcement = {
  id: string;
  title: string;
  body: string;
  tone: 'info' | 'warning';
  active: boolean;
  live: boolean;
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export default function AdminAnnouncementsPage() {
  const { session } = useAdminSession();
  const [items, setItems] = useState<Announcement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [tone, setTone] = useState<'info' | 'warning'>('info');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [active, setActive] = useState(true);

  const headers = useCallback(
    (json = false): HeadersInit => ({
      ...(json ? { 'Content-Type': 'application/json' } : {}),
      Authorization: `Bearer ${session.access_token}`,
    }),
    [session]
  );

  const load = useCallback(async () => {
    if (!session?.access_token) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(apiUrl('/api/admin/announcements'), { headers: headers(), cache: 'no-store' });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Could not load announcements.');
      setItems(payload.announcements || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load announcements.');
    } finally {
      setLoading(false);
    }
  }, [session, headers]);

  useEffect(() => {
    load();
  }, [load]);

  async function create() {
    setBusy('create');
    setNotice(null);
    try {
      const res = await fetch(apiUrl('/api/admin/announcements'), {
        method: 'POST',
        headers: headers(true),
        body: JSON.stringify({
          title,
          body,
          tone,
          active,
          startsAt: startsAt ? new Date(startsAt).toISOString() : null,
          endsAt: endsAt ? new Date(endsAt).toISOString() : null,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not save the announcement.');
      setNotice({ kind: 'success', text: 'Announcement created. Signed-in users see the newest live one when the announcements flag is on.' });
      setTitle(''); setBody(''); setTone('info'); setStartsAt(''); setEndsAt(''); setActive(true);
      await load();
    } catch (e) {
      setNotice({ kind: 'error', text: e instanceof Error ? e.message : 'Could not save the announcement.' });
    } finally {
      setBusy(null);
    }
  }

  async function toggle(item: Announcement) {
    setBusy(`toggle-${item.id}`);
    setNotice(null);
    try {
      const res = await fetch(apiUrl('/api/admin/announcements'), {
        method: 'PATCH',
        headers: headers(true),
        body: JSON.stringify({ id: item.id, active: !item.active }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not update the announcement.');
      setNotice({ kind: 'success', text: `“${item.title}” is now ${!item.active ? 'on' : 'off'}.` });
      await load();
    } catch (e) {
      setNotice({ kind: 'error', text: e instanceof Error ? e.message : 'Could not update the announcement.' });
    } finally {
      setBusy(null);
    }
  }

  async function remove(item: Announcement, confirmed = false) {
    if (!confirmed && !(await requestConfirm({ message: `Delete the announcement “${item.title}”? This cannot be undone.`, title: 'Delete announcement', confirmLabel: 'Delete announcement', cancelLabel: 'Keep it' }))) return;
    setBusy(`delete-${item.id}`);
    setNotice(null);
    try {
      const res = await fetch(apiUrl('/api/admin/announcements'), {
        method: 'DELETE',
        headers: headers(true),
        body: JSON.stringify({ id: item.id }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not delete the announcement.');
      setNotice({ kind: 'success', text: 'Announcement deleted.' });
      await load();
    } catch (e) {
      setNotice({ kind: 'error', text: e instanceof Error ? e.message : 'Could not delete the announcement.' });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <div className="adm-page-title">Announcements</div>
          <p className="adm-page-description">
            Messages shown to signed-in users as a dismissible banner. The newest live one shows while the announcements flag is on.
          </p>
        </div>
      </div>

      {notice && <div className={`adm-notice adm-notice-${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>{notice.text}</div>}

      <section className="adm-panel" aria-label="New announcement">
        <h2 className="adm-panel-title">New announcement</h2>
        <div className="adm-btn-row" style={{ alignItems: 'flex-end' }}>
          <label className="adm-field" style={{ flex: '1 1 260px' }}>
            <span className="adm-field-label">Title</span>
            <input className="adm-input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} aria-label="Announcement title" />
          </label>
          <label className="adm-field">
            <span className="adm-field-label">Tone</span>
            <select className="adm-select" value={tone} onChange={(e) => setTone(e.target.value === 'warning' ? 'warning' : 'info')} aria-label="Announcement tone">
              <option value="info">Info</option>
              <option value="warning">Warning</option>
            </select>
          </label>
          <label className="adm-field">
            <span className="adm-field-label">Starts (optional)</span>
            <input className="adm-input" type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} aria-label="Announcement start" />
          </label>
          <label className="adm-field">
            <span className="adm-field-label">Ends (optional)</span>
            <input className="adm-input" type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} aria-label="Announcement end" />
          </label>
        </div>
        <label className="adm-field">
          <span className="adm-field-label">Message</span>
          <textarea className="adm-textarea" value={body} onChange={(e) => setBody(e.target.value)} maxLength={1000} aria-label="Announcement message" />
        </label>
        <div className="adm-btn-row">
          <button type="button" className="adm-switch" onClick={() => setActive((v) => !v)} aria-pressed={active} aria-label={`Announcement active: ${active ? 'On' : 'Off'}`}>
            <span className={`adm-switch-track${active ? ' adm-switch-track-on' : ''}`}><span className="adm-switch-knob" /></span>
            {active ? 'On' : 'Off'}
          </button>
          <button type="button" className="adm-btn adm-btn-primary" onClick={create} disabled={busy === 'create'}>
            {busy === 'create' ? 'Saving…' : 'Create announcement'}
          </button>
        </div>
      </section>

      {error && <div className="adm-notice adm-notice-error" role="alert">{error}</div>}
      {loading && items.length === 0 && <div className="adm-panel"><InstrumentLoadingState label="Loading announcements" variant="panel" rows={3} /></div>}

      {!loading && items.length === 0 && !error && (
        <div className="adm-panel">
          <h2 className="adm-panel-title">No announcements yet</h2>
          <p className="adm-empty-note">Create one above. Users see it as a banner in the app until they dismiss it or you turn it off.</p>
        </div>
      )}

      {items.map((item) => (
        <section key={item.id} className="adm-panel" aria-label={item.title}>
          <div className="adm-panel-head">
            <div>
              <h2 className="adm-panel-title">{item.title}</h2>
              <p className="adm-panel-subtitle">{item.body}</p>
            </div>
            <span className={`adm-badge${item.live ? ' adm-badge-ok' : ''}`}>{item.live ? 'Live' : item.active ? 'Scheduled or ended' : 'Off'}</span>
          </div>
          <div className="adm-row-meta">
            Tone: {item.tone}
            {item.startsAt ? ` · Starts ${new Date(item.startsAt).toLocaleString()}` : ''}
            {item.endsAt ? ` · Ends ${new Date(item.endsAt).toLocaleString()}` : ''}
            {` · Created ${new Date(item.createdAt).toLocaleString()}`}
          </div>
          <div className="adm-btn-row">
            <button type="button" className="adm-switch" onClick={() => toggle(item)} disabled={busy === `toggle-${item.id}`} aria-pressed={item.active} aria-label={`${item.title}: ${item.active ? 'On' : 'Off'}`}>
              <span className={`adm-switch-track${item.active ? ' adm-switch-track-on' : ''}`}><span className="adm-switch-knob" /></span>
              {item.active ? 'On' : 'Off'}
            </button>
            <HoldToConfirm className="adm-btn adm-btn-sm adm-btn-danger" hint="Hold to delete" onClickFallback={() => void remove(item)} onConfirm={() => void remove(item, true)} disabled={busy === `delete-${item.id}`}>
              Delete
            </HoldToConfirm>
          </div>
        </section>
      ))}
    </div>
  );
}
