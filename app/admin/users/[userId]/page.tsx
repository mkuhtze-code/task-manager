'use client';

import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useAdminSession } from '../../AdminContext';
import { apiUrl } from '@/lib/authedFetch';
import { formatRelative } from '@/components/admin/format';
import InfoTip from '@/components/InfoTip';

type User = {
  id: string;
  email: string | null;
  createdAt: string;
  status: 'active' | 'terminated';
  role: 'user' | 'support' | 'admin' | 'owner';
  plan: 'free' | 'premium' | 'trusted_tester';
  onboarded: boolean;
  teams: { id: string; name: string; role: string }[];
  lastSignInAt: string | null;
};

type Detail = {
  user: User;
  usage: { tasks: number; tasksDone: number; jobs: number; meetings: number; trips: number; captures: number };
  credits: { balance: number; updatedAt: string | null };
  ledger: { id: string; delta: number; reason: string; created_at: string }[];
  recentActivity: { type: string; title: string; timestamp: string }[];
  generatedAt: string;
};

type DataView = {
  readOnly: boolean;
  note: string;
  counts: { tasks: number; jobs: number; meetings: number; trips: number };
  recent: {
    tasks: { id: string; title: string; status: string; at: string }[];
    jobs: { id: string; title: string; at: string }[];
    meetings: { id: string; title: string; status: string; at: string }[];
    trips: { id: string; title: string; at: string }[];
  };
};

export default function AdminUserDetailPage() {
  const { session } = useAdminSession();
  const params = useParams<{ userId: string }>();
  const router = useRouter();
  const userId = typeof params.userId === 'string' ? params.userId : '';

  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const [role, setRole] = useState('');
  const [plan, setPlan] = useState('');
  const [signInLink, setSignInLink] = useState('');
  const [dataView, setDataView] = useState<DataView | null>(null);
  const [showDelete, setShowDelete] = useState(false);
  const [typedEmail, setTypedEmail] = useState('');

  const authHeaders = useCallback(
    (json = false): HeadersInit => ({
      ...(json ? { 'Content-Type': 'application/json' } : {}),
      Authorization: `Bearer ${session.access_token}`,
    }),
    [session]
  );

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(apiUrl(`/api/admin/users/${userId}`), { headers: authHeaders(), cache: 'no-store' });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Could not load this user.');
      setDetail(payload as Detail);
      setRole(payload.user.role);
      setPlan(payload.user.plan);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load this user.');
    } finally {
      setLoading(false);
    }
  }, [userId, authHeaders]);

  useEffect(() => {
    load();
  }, [load]);

  async function call<T>(key: string, path: string, init: RequestInit, successText: string): Promise<T | null> {
    setBusy(key);
    setNotice(null);
    try {
      const res = await fetch(apiUrl(path), { ...init, headers: { ...authHeaders(true), ...(init.headers || {}) } });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || `Request failed (${res.status})`);
      setNotice({ kind: 'success', text: successText });
      return payload as T;
    } catch (e) {
      setNotice({ kind: 'error', text: e instanceof Error ? e.message : 'Could not complete this action.' });
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function saveRoleAndPlan() {
    if (!detail) return;
    const body: Record<string, unknown> = {};
    if (role !== detail.user.role) body.role = role;
    if (plan !== detail.user.plan) body.plan = plan;
    if (Object.keys(body).length === 0) {
      setNotice({ kind: 'error', text: 'Change the role or plan first.' });
      return;
    }
    const ok = await call('save', `/api/admin/users/${userId}`, { method: 'PATCH', body: JSON.stringify(body) }, 'Role and plan saved.');
    if (ok) await load();
  }

  async function setStatus(next: 'active' | 'terminated') {
    const ok = await call(
      'status',
      `/api/admin/users/${userId}/status`,
      { method: 'POST', body: JSON.stringify({ status: next }) },
      next === 'terminated' ? 'Account suspended and signed out.' : 'Account reactivated.'
    );
    if (ok) await load();
  }

  async function createSignInLink() {
    setSignInLink('');
    const typed = window.prompt(
      'Owner only. Type the account email to confirm creating a sign-in link. The user will be notified.'
    );
    if (!typed || !typed.trim()) return;
    const payload = await call<{ link: string }>(
      'link',
      `/api/admin/users/${userId}/sign-in-link`,
      { method: 'POST', body: JSON.stringify({ confirmEmail: typed }) },
      'Sign-in link created. The user was notified. It is shown once and never stored.'
    );
    if (payload?.link) setSignInLink(payload.link);
  }

  async function loadDataView() {
    setDataView(null);
    setBusy('data');
    setNotice(null);
    try {
      const res = await fetch(apiUrl(`/api/admin/users/${userId}/data`), { headers: authHeaders(), cache: 'no-store' });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Could not load the data view.');
      setDataView(payload as DataView);
    } catch (e) {
      setNotice({ kind: 'error', text: e instanceof Error ? e.message : 'Could not load the data view.' });
    } finally {
      setBusy(null);
    }
  }

  async function exportUser() {
    setBusy('export');
    setNotice(null);
    try {
      const res = await fetch(apiUrl(`/api/admin/users/${userId}/export`), { headers: authHeaders(), cache: 'no-store' });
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

  async function deleteUser() {
    const ok = await call(
      'delete',
      `/api/admin/users/${userId}`,
      { method: 'DELETE', body: JSON.stringify({ confirmEmail: typedEmail }) },
      'Account deleted.'
    );
    if (ok) {
      setShowDelete(false);
      router.push('/admin/users');
      router.refresh();
    }
  }

  if (loading && !detail) {
    return (
      <div className="adm-page">
        <div className="adm-page-head">
          <div>
            <div className="adm-page-title">User detail</div>
            <p className="adm-page-description">Loading…</p>
          </div>
        </div>
        <div className="adm-panel"><InstrumentLoadingState label="Loading user" variant="panel" rows={3} /></div>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="adm-page">
        <div className="adm-page-head">
          <div>
            <div className="adm-page-title">User detail</div>
          </div>
        </div>
        <div className="adm-panel">
          <p className="adm-error" role="alert">{error || 'That user was not found.'}</p>
          <div className="adm-btn-row">
            <Link href="/admin/users" className="adm-btn">Back to users</Link>
            <button type="button" className="adm-btn adm-btn-quiet" onClick={load}>Try again</button>
          </div>
        </div>
      </div>
    );
  }

  const u = detail.user;
  const isSuspended = u.status === 'terminated';

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <div className="adm-page-title">{u.email || u.id}</div>
          <p className="adm-page-description">
            User detail · <Link href="/admin/users" className="adm-action-link">Back to users</Link>
          </p>
        </div>
        <div className="adm-page-head-right">
          <span className={`adm-badge${isSuspended ? ' adm-badge-danger' : ' adm-badge-ok'}`}>{isSuspended ? 'Suspended' : 'Active'}</span>
        </div>
      </div>

      {notice && (
        <div className={`adm-notice adm-notice-${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>
          {notice.text}
        </div>
      )}

      <div className="adm-detail-grid">
        <section className="adm-panel">
          <h2 className="adm-panel-title">Profile</h2>
          <dl className="adm-kv">
            <dt>Email</dt><dd>{u.email || '—'}</dd>
            <dt>User id</dt><dd>{u.id}</dd>
            <dt>Signed up</dt><dd>{new Date(u.createdAt).toLocaleString()}</dd>
            <dt>Role</dt><dd>{u.role}</dd>
            <dt>Plan</dt><dd>{u.plan === 'premium' ? 'Dokkit' : u.plan === 'trusted_tester' ? 'Trusted tester' : 'Free'}</dd>
            <dt>Status</dt><dd>{isSuspended ? 'Suspended' : 'Active'}</dd>
            <dt>Onboarded</dt><dd>{u.onboarded ? 'Yes' : 'No'}</dd>
            <dt>Last sign in</dt><dd>{u.lastSignInAt ? new Date(u.lastSignInAt).toLocaleString() : '—'}</dd>
            <dt>Teams</dt>
            <dd>
              {u.teams.length === 0 ? 'None' : u.teams.map((t) => (
                <span key={t.id} style={{ marginRight: 6 }}>
                  <Link href={`/admin/teams/${t.id}`} className="adm-action-link">{t.name}</Link> ({t.role})
                </span>
              ))}
            </dd>
            <dt>Credits</dt><dd><span className="adm-balance">{detail.credits.balance}</span></dd>
          </dl>
        </section>

        <section className="adm-panel">
          <h2 className="adm-panel-title">Usage</h2>
          <div className="adm-stat-row">
            <div className="adm-stat"><span className="adm-stat-value">{detail.usage.tasks}</span><span className="adm-stat-label">Tasks</span></div>
            <div className="adm-stat"><span className="adm-stat-value">{detail.usage.tasksDone}</span><span className="adm-stat-label">Tasks done</span></div>
            <div className="adm-stat"><span className="adm-stat-value">{detail.usage.jobs}</span><span className="adm-stat-label">Jobs</span></div>
            <div className="adm-stat"><span className="adm-stat-value">{detail.usage.meetings}</span><span className="adm-stat-label">Meetings</span></div>
            <div className="adm-stat"><span className="adm-stat-value">{detail.usage.trips}</span><span className="adm-stat-label">Trips</span></div>
            <div className="adm-stat"><span className="adm-stat-value">{detail.usage.captures}</span><span className="adm-stat-label">Captures</span></div>
          </div>
          <div>
            <div className="adm-subheading">Recent activity</div>
            {detail.recentActivity.length === 0 ? (
              <p className="adm-empty-note">No recent activity.</p>
            ) : (
              <ul className="adm-rows">
                {detail.recentActivity.map((a, i) => (
                  <li key={`${a.timestamp}-${i}`} className="adm-row">
                    <span className="adm-row-primary">{a.title}</span>
                    <span className="adm-row-meta">{a.type} · {formatRelative(a.timestamp)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      <section className="adm-panel">
        <h2 className="adm-panel-title">Role and plan <InfoTip label="About role and plan changes">Role changes need an owner. Plan changes need an admin. Both are recorded in the audit log with before and after values.</InfoTip></h2>
        <div className="adm-btn-row" style={{ alignItems: 'flex-end' }}>
          <label className="adm-field">
            <span className="adm-field-label">Role</span>
            <select className="adm-select" value={role} onChange={(e) => setRole(e.target.value)} aria-label="User role">
              <option value="user">User</option>
              <option value="support">Support (read-only admin)</option>
              <option value="admin">Admin</option>
              <option value="owner">Owner</option>
            </select>
          </label>
          <label className="adm-field">
            <span className="adm-field-label">Plan</span>
            <select className="adm-select" value={plan} onChange={(e) => setPlan(e.target.value)} aria-label="User plan">
              <option value="free">Free</option>
              <option value="premium">Dokkit</option>
              <option value="trusted_tester">Trusted tester</option>
            </select>
          </label>
          <button type="button" className="adm-btn adm-btn-primary" onClick={saveRoleAndPlan} disabled={busy === 'save'}>
            {busy === 'save' ? 'Saving…' : 'Save role and plan'}
          </button>
        </div>
      </section>

      <section className="adm-panel">
        <h2 className="adm-panel-title">Account actions</h2>
        <div className="adm-action-grid">
          <div className="adm-action-card">
            <div className="adm-action-card-title">{isSuspended ? 'Reactivate account' : 'Suspend account'}</div>
            <InfoTip label="About account status">
              {isSuspended
                ? 'Restore access. The user can sign in again.'
                : 'Signs the user out everywhere and blocks protected routes until reactivated.'}
            </InfoTip>
            <button
              type="button"
              className={`adm-btn${isSuspended ? ' adm-btn-primary' : ' adm-btn-danger'}`}
              onClick={() => setStatus(isSuspended ? 'active' : 'terminated')}
              disabled={busy === 'status'}
            >
              {busy === 'status' ? 'Saving…' : isSuspended ? 'Reactivate' : 'Suspend'}
            </button>
          </div>

          <div className="adm-action-card">
            <div className="adm-action-card-title">Send a sign-in link</div>
            <InfoTip label="About sign-in links">Creates a one-time magic link. It is shown once here and never stored or written to the audit log.</InfoTip>
            <button type="button" className="adm-btn" onClick={createSignInLink} disabled={busy === 'link' || isSuspended || !u.email}>
              {busy === 'link' ? 'Creating…' : 'Create sign-in link'}
            </button>
            {signInLink && (
              <div className="adm-field">
                <span className="adm-field-label">One-time link</span>
                <input className="adm-input" readOnly value={signInLink} aria-label="Sign-in link" onFocus={(e) => e.currentTarget.select()} />
                <button type="button" className="adm-btn adm-btn-sm" onClick={() => navigator.clipboard?.writeText(signInLink)}>Copy link</button>
              </div>
            )}
          </div>

          <div className="adm-action-card">
            <div className="adm-action-card-title">Export data</div>
            <InfoTip label="About exporting user data">Downloads a JSON file of this user&apos;s data. Secrets and tokens are removed. Recorded in the audit log.</InfoTip>
            <button type="button" className="adm-btn" onClick={exportUser} disabled={busy === 'export'}>
              {busy === 'export' ? 'Preparing…' : 'Export data (JSON)'}
            </button>
          </div>

          <div className="adm-action-card">
            <div className="adm-action-card-title">Read-only data view</div>
            <InfoTip label="About the read-only data view">Counts, titles and dates only. No tokens, files or message bodies. There is no act-as-user login.</InfoTip>
            <button type="button" className="adm-btn" onClick={loadDataView} disabled={busy === 'data'}>
              {busy === 'data' ? 'Loading…' : 'Show read-only view'}
            </button>
          </div>

          <div className="adm-action-card">
            <div className="adm-action-card-title">Delete account</div>
            <p className="adm-action-card-copy">Permanently deletes the login and its data. You cannot undo this. Type the full email to confirm.</p>
            {!showDelete ? (
              <button type="button" className="adm-btn adm-btn-danger" onClick={() => setShowDelete(true)}>Delete account…</button>
            ) : (
              <div className="adm-field">
                <label className="adm-field-label" htmlFor="adm-delete-confirm">Type {u.email || u.id} to confirm</label>
                <input
                  id="adm-delete-confirm"
                  className="adm-input"
                  value={typedEmail}
                  onChange={(e) => setTypedEmail(e.target.value)}
                  autoComplete="off"
                />
                <div className="adm-btn-row">
                  <button type="button" className="adm-btn adm-btn-danger" onClick={deleteUser} disabled={busy === 'delete'}>
                    {busy === 'delete' ? 'Deleting…' : 'Delete this account'}
                  </button>
                  <button type="button" className="adm-btn adm-btn-quiet" onClick={() => { setShowDelete(false); setTypedEmail(''); }}>Cancel</button>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {dataView && (
        <section className="adm-panel" aria-label="Read-only data view">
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
                    <li key={t.id} className="adm-row"><span className="adm-row-primary">{t.title}</span><span className="adm-row-meta">{t.status} · {new Date(t.at).toLocaleDateString()}</span></li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <div className="adm-subheading">Recent jobs and meetings</div>
              {dataView.recent.jobs.length + dataView.recent.meetings.length === 0 ? <p className="adm-empty-note">None</p> : (
                <ul className="adm-rows">
                  {dataView.recent.jobs.map((j) => (
                    <li key={j.id} className="adm-row"><span className="adm-row-primary">{j.title}</span><span className="adm-row-meta">job · {new Date(j.at).toLocaleDateString()}</span></li>
                  ))}
                  {dataView.recent.meetings.map((m) => (
                    <li key={m.id} className="adm-row"><span className="adm-row-primary">{m.title}</span><span className="adm-row-meta">meeting · {new Date(m.at).toLocaleDateString()}</span></li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
      )}

      {detail.ledger.length > 0 && (
        <section className="adm-panel">
          <h2 className="adm-panel-title">Credit history</h2>
          <ul className="adm-rows">
            {detail.ledger.map((l) => (
              <li key={l.id} className="adm-row">
                <span className="adm-row-primary">{l.delta > 0 ? `+${l.delta}` : l.delta} · {l.reason}</span>
                <span className="adm-row-meta">{new Date(l.created_at).toLocaleString()}</span>
              </li>
            ))}
          </ul>
          <Link href="/admin/plans" className="adm-action-link">Adjust credits in Plans and credits →</Link>
        </section>
      )}
    </div>
  );
}
