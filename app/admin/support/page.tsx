'use client';

import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { ShimmerText } from '@/lib/ui/motion';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useAdminSession } from '../AdminContext';
import { apiUrl } from '@/lib/authedFetch';
import { useAdminFetch } from '@/lib/admin/useAdminFetch';

type OverviewLite = { feedback: { total: number; open: number; replied: number } };
type UserOption = { id: string; email: string | null; plan: string; status: string };
type DataView = {
  readOnly: boolean;
  note: string;
  counts: { tasks: number; jobs: number; meetings: number; trips: number };
  recent: {
    tasks: { id: string; title: string; status: string; at: string }[];
    jobs: { id: string; title: string; at: string }[];
    meetings: { id: string; title: string; status: string; at: string }[];
  };
};

/** Support queue is Feedback until a separate support product exists. */
export default function AdminSupportPage() {
  const { session } = useAdminSession();
  const { data, loading, error } = useAdminFetch<OverviewLite>('/api/admin/overview', session?.access_token);

  const [users, setUsers] = useState<UserOption[]>([]);
  const [userId, setUserId] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [dataView, setDataView] = useState<DataView | null>(null);

  const headers = useCallback(
    (): HeadersInit => ({ Authorization: `Bearer ${session.access_token}` }),
    [session]
  );

  useEffect(() => {
    if (!session?.access_token) return;
    (async () => {
      try {
        const res = await fetch(apiUrl('/api/admin/users?pageSize=100&sort=email&dir=asc'), { headers: headers(), cache: 'no-store' });
        if (!res.ok) return;
        const payload = await res.json();
        setUsers(payload.users || []);
      } catch {
        /* picker is optional */
      }
    })();
  }, [session, headers]);

  async function exportUser() {
    if (!userId) {
      setNotice({ kind: 'error', text: 'Choose a user first.' });
      return;
    }
    setBusy('export');
    setNotice(null);
    try {
      const res = await fetch(apiUrl(`/api/admin/users/${userId}/export`), { headers: headers(), cache: 'no-store' });
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(payload.error || 'Could not export this user.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dokkit-user-${userId.slice(0, 8)}-export.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setNotice({ kind: 'success', text: 'Export downloaded. Secrets were removed. The export is recorded in the audit log.' });
    } catch (e) {
      setNotice({ kind: 'error', text: e instanceof Error ? e.message : 'Could not export this user.' });
    } finally {
      setBusy(null);
    }
  }

  async function loadDataView() {
    if (!userId) {
      setNotice({ kind: 'error', text: 'Choose a user first.' });
      return;
    }
    setBusy('data');
    setNotice(null);
    setDataView(null);
    try {
      const res = await fetch(apiUrl(`/api/admin/users/${userId}/data`), { headers: headers(), cache: 'no-store' });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not load the data view.');
      setDataView(payload as DataView);
    } catch (e) {
      setNotice({ kind: 'error', text: e instanceof Error ? e.message : 'Could not load the data view.' });
    } finally {
      setBusy(null);
    }
  }

  const fb = data?.feedback;

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <div className="adm-page-title">Support tools</div>
          <p className="adm-page-description">
            Support queue via Feedback, plus a user data export and a safe read-only data view. There is no act-as-user login.
          </p>
        </div>
      </div>

      {notice && <div className={`adm-notice adm-notice-${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>{notice.text}</div>}

      <div className="adm-grid adm-grid-7-5">
        <section className="adm-panel" aria-label="Feedback queue">
          <h2 className="adm-panel-title">Feedback queue</h2>
          <p className="adm-panel-subtitle">
            Support is handled through the Feedback inbox. Message content is only available on the Feedback page (admin API, audited).
          </p>
          {error && <p className="adm-error" role="alert">{error}</p>}
          {loading && !fb && <InstrumentLoadingState label="Loading feedback summary" variant="panel" rows={3} />}
          {fb && (
            <div className="adm-stat-row">
              <div className="adm-stat"><span className="adm-stat-value">{fb.total}</span><span className="adm-stat-label">Total</span></div>
              <div className="adm-stat"><span className="adm-stat-value">{fb.open}</span><span className="adm-stat-label">Awaiting reply</span></div>
              <div className="adm-stat"><span className="adm-stat-value">{fb.replied}</span><span className="adm-stat-label">Replied</span></div>
            </div>
          )}
          <div>
            <Link href="/admin/feedback" className="adm-action-link">Open Feedback inbox →</Link>
          </div>
        </section>

        <section className="adm-panel" aria-label="User data tools">
          <h2 className="adm-panel-title">User data tools</h2>
          <p className="adm-panel-subtitle">Choose a user, then export their data or open the read-only view. Both actions are audited.</p>
          <label className="adm-field">
            <span className="adm-field-label">User</span>
            <select className="adm-select" value={userId} onChange={(e) => { setUserId(e.target.value); setDataView(null); }} aria-label="Choose a user">
              <option value="">Choose a user</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>{u.email || u.id}{u.status === 'terminated' ? ' (suspended)' : ''}</option>
              ))}
            </select>
          </label>
          <div className="adm-btn-row">
            <button type="button" className="adm-btn" onClick={exportUser} disabled={busy === 'export' || !userId}>
              {busy === 'export' ? 'Preparing…' : 'Export data (JSON)'}
            </button>
            <button type="button" className="adm-btn" onClick={loadDataView} disabled={busy === 'data' || !userId}>
              {busy === 'data' ? <ShimmerText>Loading…</ShimmerText> : 'Show read-only view'}
            </button>
            {userId && <Link href={`/admin/users/${userId}`} className="adm-btn adm-btn-quiet">Open user detail</Link>}
          </div>
          <p className="adm-empty-note">
            The read-only view shows counts, titles and dates only. No tokens, files or message bodies. It cannot change the user&apos;s data.
          </p>
        </section>
      </div>

      {dataView && (
        <section className="adm-panel" aria-label="Read-only user data">
          <h2 className="adm-panel-title">Read-only data view</h2>
          <div className="adm-notice adm-notice-info">{dataView.note}</div>
          <div className="adm-stat-row">
            <div className="adm-stat"><span className="adm-stat-value">{dataView.counts.tasks}</span><span className="adm-stat-label">Tasks</span></div>
            <div className="adm-stat"><span className="adm-stat-value">{dataView.counts.jobs}</span><span className="adm-stat-label">Jobs</span></div>
            <div className="adm-stat"><span className="adm-stat-value">{dataView.counts.meetings}</span><span className="adm-stat-label">Meetings</span></div>
            <div className="adm-stat"><span className="adm-stat-value">{dataView.counts.trips}</span><span className="adm-stat-label">Trips</span></div>
          </div>
          <div className="adm-detail-grid">
            <div>
              <div className="adm-subheading">Recent tasks</div>
              {dataView.recent.tasks.length === 0 ? <p className="adm-empty-note">None</p> : (
                <ul className="adm-rows">
                  {dataView.recent.tasks.map((t) => (
                    <li key={t.id} className="adm-row"><span className="adm-row-primary">{t.title}</span><span className="adm-row-meta">{t.status}</span></li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <div className="adm-subheading">Recent jobs and meetings</div>
              {dataView.recent.jobs.length + dataView.recent.meetings.length === 0 ? <p className="adm-empty-note">None</p> : (
                <ul className="adm-rows">
                  {dataView.recent.jobs.map((j) => (
                    <li key={j.id} className="adm-row"><span className="adm-row-primary">{j.title}</span><span className="adm-row-meta">job</span></li>
                  ))}
                  {dataView.recent.meetings.map((m) => (
                    <li key={m.id} className="adm-row"><span className="adm-row-primary">{m.title}</span><span className="adm-row-meta">meeting</span></li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
