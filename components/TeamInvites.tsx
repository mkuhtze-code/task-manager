'use client';

import { useEffect, useState } from 'react';
import { authedFetch, authedGet } from '@/lib/authedFetch';
import type { PendingTeamInvite } from '@/lib/teams/readModel';

type InviteListResponse = {
  invites?: PendingTeamInvite[];
  error?: string;
};

type TeamInvitesProps = {
  onAccepted?: () => void;
};

/**
 * The caller's pending team invites. The Accept button uses the team id from
 * the list, so the person needs no invite link.
 */
export default function TeamInvites({ onAccepted }: TeamInvitesProps) {
  const [invites, setInvites] = useState<PendingTeamInvite[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [accepting, setAccepting] = useState<string | null>(null);
  const [joined, setJoined] = useState('');

  useEffect(() => {
    let cancelled = false;
    authedGet<InviteListResponse>('/api/teams/invites')
      .then((res) => {
        if (cancelled) return;
        if (!res.ok) {
          setError(res.data.error || 'Could not load team invites.');
          return;
        }
        setInvites(res.data.invites ?? []);
      })
      .catch(() => {
        if (!cancelled) setError('Could not load team invites.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function acceptInvite(invite: PendingTeamInvite) {
    setAccepting(invite.teamId);
    setError('');
    setJoined('');
    try {
      const payload = (await authedFetch(
        `/api/teams/${invite.teamId}/members/accept`,
        {}
      )) as { error?: string };
      if (payload?.error) {
        setError(payload.error);
        return;
      }
      setInvites((current) =>
        current.filter((row) => row.teamId !== invite.teamId)
      );
      setJoined(invite.teamName);
      onAccepted?.();
    } catch {
      setError('Could not accept this invite.');
    } finally {
      setAccepting(null);
    }
  }

  return (
    <>
      <p className="account-card-kicker">Pending</p>
      <h2 className="account-card-heading">Team invites</h2>
      <p className="account-muted">
        When someone invites you to a team, it appears here. Accept an invite to
        join.
      </p>

      {loading && <p className="account-muted">Loading invites…</p>}

      {!loading && invites.length > 0 && (
        <ul className="account-invite-list">
          {invites.map((invite) => (
            <li key={invite.teamId} className="account-invite">
              <div className="account-invite-main">
                <strong className="account-invite-name">
                  {invite.teamName}
                </strong>
                <span className="account-invite-role">
                  You will join as {invite.role === 'admin' ? 'admin' : 'member'}.
                </span>
              </div>
              <button
                type="button"
                className="btn btn-steel ux-button ux-button--primary"
                disabled={accepting !== null}
                onClick={() => void acceptInvite(invite)}
                aria-label={`Accept invite to ${invite.teamName}`}
              >
                {accepting === invite.teamId ? 'Joining…' : 'Accept'}
              </button>
            </li>
          ))}
        </ul>
      )}

      {!loading && !error && invites.length === 0 && (
        <p className="account-muted">No pending invites.</p>
      )}

      {joined && (
        <p className="account-notice" role="status">
          You joined {joined}.
        </p>
      )}
      {error && (
        <p className="account-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
