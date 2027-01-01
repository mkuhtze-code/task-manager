'use client';

import InfoTip from '@/components/InfoTip';

import { SearchExpand } from '@/lib/ui/motion';
import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAdminSession } from '../AdminContext';
import { apiUrl } from '@/lib/authedFetch';
import { useAdminFetch } from '@/lib/admin/useAdminFetch';

type Team = {
  id: string;
  name: string;
  ownerId: string;
  ownerEmail: string | null;
  ownerPlan: string;
  createdAt: string;
  memberCount: number;
  pendingInvites: number;
  seatsUsed: number;
  seatLimit: number;
  lastActivityAt: string | null;
};

type TeamsResponse = { teams: Team[]; seatLimit: number; generatedAt: string };

export default function AdminTeamsPage() {
  const { session } = useAdminSession();
  const { data, loading, error, reload } = useAdminFetch<TeamsResponse>('/api/admin/teams', session?.access_token);
  const [search, setSearch] = useState('');

  const teams = (data?.teams || []).filter((t) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return t.name.toLowerCase().includes(q) || (t.ownerEmail || '').toLowerCase().includes(q);
  });

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <div className="adm-page-title">Teams <InfoTip label="About teams in admin">Teams, members, owners, seats and activity. Open a team to manage members safely.</InfoTip></div>
        </div>
        <div className="adm-page-head-right">
          {!loading && data && <span className="adm-toolbar-count">{teams.length} {teams.length === 1 ? 'team' : 'teams'}</span>}
        </div>
      </div>

      <div className="adm-panel">
        <div className="adm-filter-bar-teams" style={{ display: 'grid', gap: 10 }}>
          <label className="adm-field">
            <span className="adm-field-label">Search teams</span>
            <SearchExpand className="search-expand--admin" inputClassName="adm-input" value={search} onChange={setSearch} placeholder="Team or owner email" ariaLabel="Search teams" clearLabel="Clear team search" />
          </label>
        </div>
      </div>

      {error && (
        <div className="adm-notice adm-notice-error" role="alert">
          {error} <button type="button" className="adm-action-link" onClick={reload} style={{ border: 0, background: 'none', cursor: 'pointer' }}>Try again</button>
        </div>
      )}

      {loading && !data && <div className="adm-panel"><InstrumentLoadingState label="Loading teams" variant="panel" rows={3} /></div>}

      {!loading && data && teams.length === 0 && (
        <div className="adm-panel">
          <h2 className="adm-panel-title">No teams found</h2>
          <p className="adm-empty-note">{search ? 'No team matches this search.' : 'No teams exist yet.'}</p>
        </div>
      )}

      {teams.length > 0 && (
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th scope="col">Team</th>
                <th scope="col">Owner</th>
                <th scope="col">Members</th>
                <th scope="col">Seats</th>
                <th scope="col">Invites</th>
                <th scope="col">Last activity</th>
              </tr>
            </thead>
            <tbody>
              {teams.map((t) => (
                <tr key={t.id}>
                  <td><Link href={`/admin/teams/${t.id}`} className="adm-table-link">{t.name}</Link></td>
                  <td>{t.ownerEmail || t.ownerId}</td>
                  <td>{t.memberCount}</td>
                  <td>
                    <span className={`adm-badge${t.seatsUsed >= t.seatLimit ? ' adm-badge-warn' : ''}`}>
                      {t.seatsUsed} of {t.seatLimit}
                    </span>
                  </td>
                  <td>{t.pendingInvites}</td>
                  <td>{t.lastActivityAt ? new Date(t.lastActivityAt).toLocaleDateString() : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
