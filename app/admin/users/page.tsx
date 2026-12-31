'use client';

import InfoTip from '@/components/InfoTip';

import { SearchExpand } from '@/lib/ui/motion';
import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useAdminSession } from '../AdminContext';
import { apiUrl } from '@/lib/authedFetch';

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

type UsersResponse = {
  users: User[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
  teamOptions: { id: string; name: string }[];
  generatedAt: string;
};

const SORTS: { key: string; label: string }[] = [
  { key: 'createdAt', label: 'Signed up' },
  { key: 'email', label: 'Email' },
  { key: 'role', label: 'Role' },
  { key: 'plan', label: 'Plan' },
  { key: 'status', label: 'Status' },
];

function formatDate(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export default function AdminUsersPage() {
  const { session } = useAdminSession();
  const [data, setData] = useState<UsersResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('all');
  const [plan, setPlan] = useState('all');
  const [team, setTeam] = useState('all');
  const [status, setStatus] = useState('all');
  const [sort, setSort] = useState('createdAt');
  const [dir, setDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const requestId = useRef(0);

  const load = useCallback(async () => {
    if (!session?.access_token) return;
    const id = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({
        search,
        role,
        plan,
        team,
        status,
        sort,
        dir,
        page: String(page),
        pageSize: '25',
      });
      const res = await fetch(apiUrl(`/api/admin/users?${params}`), {
        headers: { Authorization: `Bearer ${session.access_token}` },
        cache: 'no-store',
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Could not load users.');
      if (id !== requestId.current) return;
      setData(payload as UsersResponse);
    } catch (e) {
      if (id !== requestId.current) return;
      setError(e instanceof Error ? e.message : 'Could not load users.');
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [session, search, role, plan, team, status, sort, dir, page]);

  useEffect(() => {
    const t = setTimeout(load, 180);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [search, role, plan, team, status]);

  function toggleSort(key: string) {
    if (sort === key) setDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSort(key);
      setDir(key === 'email' ? 'asc' : 'desc');
    }
  }

  const resetFilters = () => {
    setSearch('');
    setRole('all');
    setPlan('all');
    setTeam('all');
    setStatus('all');
  };

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <div className="adm-page-title">Users <InfoTip label="About user accounts">Search, filter and manage user accounts. Open a user to change role or plan, suspend, send a sign-in link or delete.</InfoTip></div>
        </div>
        <div className="adm-page-head-right">
          {!loading && data && <span className="adm-toolbar-count">{data.total} {data.total === 1 ? 'user' : 'users'}</span>}
        </div>
      </div>

      <div className="adm-panel">
        <div className="adm-filter-bar" role="search" aria-label="Filter users">
          <label className="adm-field">
            <span className="adm-field-label">Search</span>
            <SearchExpand
              className="search-expand--admin"
              inputClassName="adm-input"
              value={search}
              onChange={setSearch}
              placeholder="Email or user id"
              ariaLabel="Search users"
              clearLabel="Clear user search"
            />
          </label>
          <label className="adm-field">
            <span className="adm-field-label">Role</span>
            <select className="adm-select" value={role} onChange={(e) => setRole(e.target.value)} aria-label="Filter by role">
              <option value="all">All roles</option>
              <option value="owner">Owner</option>
              <option value="admin">Admin</option>
              <option value="support">Support</option>
              <option value="user">User</option>
            </select>
          </label>
          <label className="adm-field">
            <span className="adm-field-label">Plan</span>
            <select className="adm-select" value={plan} onChange={(e) => setPlan(e.target.value)} aria-label="Filter by plan">
              <option value="all">All plans</option>
              <option value="free">Free</option>
              <option value="premium">Dokkit</option>
              <option value="trusted_tester">Trusted tester</option>
            </select>
          </label>
          <label className="adm-field">
            <span className="adm-field-label">Team</span>
            <select className="adm-select" value={team} onChange={(e) => setTeam(e.target.value)} aria-label="Filter by team">
              <option value="all">All teams</option>
              {(data?.teamOptions || []).map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </label>
          <label className="adm-field">
            <span className="adm-field-label">Status</span>
            <select className="adm-select" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="terminated">Suspended</option>
            </select>
          </label>
          <button type="button" className="adm-btn adm-btn-quiet" onClick={resetFilters}>Reset filters</button>
        </div>
      </div>

      {error && (
        <div className="adm-notice adm-notice-error" role="alert">
          {error}{' '}
          <button type="button" className="adm-action-link" onClick={load} style={{ border: 0, background: 'none', cursor: 'pointer' }}>Try again</button>
        </div>
      )}

      <div className="adm-table-wrap">
        <table className="adm-table">
          <thead>
            <tr>
              {SORTS.map((s) => (
                <th key={s.key} scope="col" aria-sort={sort === s.key ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                  <button type="button" className="adm-table-sort" onClick={() => toggleSort(s.key)} title={`Sort by ${s.label}`}>
                    {s.label}
                    <span aria-hidden>{sort === s.key ? (dir === 'asc' ? '▲' : '▼') : '↕'}</span>
                  </button>
                </th>
              ))}
              <th scope="col">Teams</th>
              <th scope="col">Last sign in</th>
            </tr>
          </thead>
          <tbody>
            {loading && !data && (
              <tr><td colSpan={7}><InstrumentLoadingState label="Loading users" variant="panel" rows={3} /></td></tr>
            )}
            {!loading && data && data.users.length === 0 && (
              <tr>
                <td colSpan={7}>
                  <p className="adm-empty-note">
                    {search || role !== 'all' || plan !== 'all' || team !== 'all' || status !== 'all'
                      ? 'No users match these filters. Reset the filters to see everyone.'
                      : 'No users yet.'}
                  </p>
                </td>
              </tr>
            )}
            {data?.users.map((u) => (
              <tr key={u.id}>
                <td><span className="adm-row-meta">{formatDate(u.createdAt)}</span></td>
                <td>
                  <Link href={`/admin/users/${u.id}`} className="adm-table-link">
                    {u.email || u.id}
                  </Link>
                </td>
                <td><span className={`adm-badge${u.role === 'user' ? '' : ' adm-badge-ok'}`}>{u.role}</span></td>
                <td>{u.plan === 'premium' ? 'Dokkit' : u.plan === 'trusted_tester' ? 'Trusted tester' : 'Free'}</td>
                <td>
                  <span className={`adm-badge${u.status === 'active' ? ' adm-badge-ok' : ' adm-badge-danger'}`}>
                    {u.status === 'active' ? 'Active' : 'Suspended'}
                  </span>
                </td>
                <td>
                  {u.teams.length === 0 ? (
                    <span className="adm-row-meta">None</span>
                  ) : (
                    u.teams.map((t) => (
                      <Link key={t.id} href={`/admin/teams/${t.id}`} className="adm-chip" style={{ marginRight: 4 }}>
                        {t.name}
                      </Link>
                    ))
                  )}
                </td>
                <td>{formatDate(u.lastSignInAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {data && (
        <div className="adm-pager">
          <span className="adm-toolbar-count">
            Page {data.page} of {data.pageCount} · {data.total} {data.total === 1 ? 'user' : 'users'} · {data.pageSize} per page
          </span>
          <div className="adm-btn-row">
            <button type="button" className="adm-btn" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={loading || data.page <= 1}>
              Previous
            </button>
            <button type="button" className="adm-btn" onClick={() => setPage((p) => Math.min(data.pageCount, p + 1))} disabled={loading || data.page >= data.pageCount}>
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
