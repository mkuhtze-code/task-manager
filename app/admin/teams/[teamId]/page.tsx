'use client';

import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useAdminSession } from '../../AdminContext';
import { apiUrl } from '@/lib/authedFetch';
import { HoldToConfirm } from '@/lib/ui/motion';
import { requestConfirm } from '@/lib/ui/confirm';

type Member = {
  userId: string;
  email: string | null;
  plan: string;
  teamRole: 'owner' | 'admin' | 'member';
  status: 'active' | 'invited' | 'removed';
  joinedAt: string;
  isOwner: boolean;
};

type TeamDetail = {
  team: { id: string; name: string; ownerId: string; ownerEmail: string | null; createdAt: string; seatsUsed: number; seatLimit: number };
  members: Member[];
  activity: { id: string; action: string; actorEmail: string | null; targetEmail: string | null; role: string | null; createdAt: string }[];
  generatedAt: string;
};

export default function AdminTeamDetailPage() {
  const { session } = useAdminSession();
  const params = useParams<{ teamId: string }>();
  const teamId = typeof params.teamId === 'string' ? params.teamId : '';

  const [data, setData] = useState<TeamDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    if (!teamId || !session?.access_token) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(apiUrl(`/api/admin/teams/${teamId}`), {
        headers: { Authorization: `Bearer ${session.access_token}` },
        cache: 'no-store',
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Could not load this team.');
      setData(payload as TeamDetail);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load this team.');
    } finally {
      setLoading(false);
    }
  }, [teamId, session]);

  useEffect(() => {
    load();
  }, [load]);

  async function act(action: string, userId: string, role?: string, successText?: string, confirmed = false) {
    if (!session?.access_token) return;
    if (action === 'remove_member' && !confirmed && !(await requestConfirm({ message: 'Remove this member from the team? They lose access to team work.', title: 'Remove team member', confirmLabel: 'Remove member', cancelLabel: 'Keep member' }))) return;
    setBusy(`${action}-${userId}`);
    setNotice(null);
    try {
      const res = await fetch(apiUrl(`/api/admin/teams/${teamId}/actions`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ action, userId, role }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not complete this action.');
      setNotice({ kind: 'success', text: successText || 'Team updated.' });
      await load();
    } catch (e) {
      setNotice({ kind: 'error', text: e instanceof Error ? e.message : 'Could not complete this action.' });
    } finally {
      setBusy(null);
    }
  }

  if (loading && !data) {
    return (
      <div className="adm-page">
        <div className="adm-page-head"><div><div className="adm-page-title">Team detail</div><p className="adm-page-description">Loading…</p></div></div>
        <div className="adm-panel"><InstrumentLoadingState label="Loading team" variant="panel" rows={3} /></div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="adm-page">
        <div className="adm-page-head"><div><div className="adm-page-title">Team detail</div></div></div>
        <div className="adm-panel">
          <p className="adm-error" role="alert">{error || 'That team was not found.'}</p>
          <div className="adm-btn-row">
            <Link href="/admin/teams" className="adm-btn">Back to teams</Link>
            <button type="button" className="adm-btn adm-btn-quiet" onClick={load}>Try again</button>
          </div>
        </div>
      </div>
    );
  }

  const { team, members, activity } = data;

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <div className="adm-page-title">{team.name}</div>
          <p className="adm-page-description">Team detail · <Link href="/admin/teams" className="adm-action-link">Back to teams</Link></p>
        </div>
        <div className="adm-page-head-right">
          <span className="adm-badge">{team.seatsUsed} of {team.seatLimit} seats used</span>
        </div>
      </div>

      {notice && <div className={`adm-notice adm-notice-${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>{notice.text}</div>}

      <section className="adm-panel">
        <h2 className="adm-panel-title">Members</h2>
        <p className="adm-panel-subtitle">The owner cannot be removed here. Ownership is never transferred from the console.</p>
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th scope="col">Member</th>
                <th scope="col">Role</th>
                <th scope="col">Status</th>
                <th scope="col">Joined</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {members.length === 0 && (
                <tr><td colSpan={5}><p className="adm-empty-note">This team has no members yet.</p></td></tr>
              )}
              {members.map((m) => (
                <tr key={m.userId}>
                  <td>
                    <Link href={`/admin/users/${m.userId}`} className="adm-table-link">{m.email || m.userId}</Link>
                  </td>
                  <td>
                    <span className={`adm-badge${m.isOwner ? ' adm-badge-ok' : ''}`}>{m.isOwner ? 'Owner' : m.teamRole}</span>
                  </td>
                  <td>
                    <span className={`adm-badge${m.status === 'active' ? ' adm-badge-ok' : m.status === 'invited' ? ' adm-badge-warn' : ' adm-badge-danger'}`}>
                      {m.status}
                    </span>
                  </td>
                  <td>{new Date(m.joinedAt).toLocaleDateString()}</td>
                  <td>
                    {m.isOwner ? (
                      <span className="adm-row-meta">Protected</span>
                    ) : (
                      <div className="adm-btn-row">
                        {m.status === 'active' && (
                          <>
                            <button
                              type="button"
                              className="adm-btn adm-btn-sm"
                              disabled={busy === `set_role-${m.userId}`}
                              onClick={() => act('set_role', m.userId, m.teamRole === 'admin' ? 'member' : 'admin', m.teamRole === 'admin' ? 'Changed to member.' : 'Changed to team admin.')}
                            >
                              {m.teamRole === 'admin' ? 'Make member' : 'Make admin'}
                            </button>
                            <HoldToConfirm
                              className="adm-btn adm-btn-sm adm-btn-danger"
                              hint="Hold to delete"
                              disabled={busy === `remove_member-${m.userId}`}
                              onClickFallback={() => void act('remove_member', m.userId, undefined, 'Member removed.')}
                              onConfirm={() => void act('remove_member', m.userId, undefined, 'Member removed.', true)}
                            >
                              Remove
                            </HoldToConfirm>
                          </>
                        )}
                        {m.status === 'invited' && (
                          <button
                            type="button"
                            className="adm-btn adm-btn-sm adm-btn-danger"
                            disabled={busy === `cancel_invite-${m.userId}`}
                            onClick={() => act('cancel_invite', m.userId, undefined, 'Invite cancelled.')}
                          >
                            Cancel invite
                          </button>
                        )}
                        {m.status === 'removed' && <span className="adm-row-meta">Removed</span>}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="adm-panel">
        <h2 className="adm-panel-title">Activity</h2>
        {activity.length === 0 ? (
          <p className="adm-empty-note">No recorded team activity yet.</p>
        ) : (
          <ul className="adm-rows">
            {activity.map((a) => (
              <li key={a.id} className="adm-row">
                <span className="adm-row-primary">{a.action.replace(/_/g, ' ')}</span>
                <span className="adm-row-meta">
                  {a.actorEmail || 'someone'}
                  {a.targetEmail ? ` → ${a.targetEmail}` : ''} · {new Date(a.createdAt).toLocaleString()}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
