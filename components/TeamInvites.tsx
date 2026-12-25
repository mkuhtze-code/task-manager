'use client';

import { useEffect, useState } from 'react';
import { authedFetch, authedGet } from '@/lib/authedFetch';
import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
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
  const [declining, setDeclining] = useState<string | null>(null);
  const [confirmDecline, setConfirmDecline] = useState<string | null>(null);
  const [joined, setJoined] = useState('');
  const [declined, setDeclined] = useState('');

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
    setDeclined('');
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

  async function declineInvite(invite: PendingTeamInvite) {
    setDeclining(invite.teamId);
    setError('');
    setJoined('');
    setDeclined('');
    try {
      const payload = (await authedFetch(
        `/api/teams/${invite.teamId}/members/decline`,
        {}
      )) as { declined?: boolean; error?: string };
      if (payload?.error || !payload?.declined) {
        setError(payload?.error || 'Could not decline this invite.');
        return;
      }
      setInvites((current) =>
        current.filter((row) => row.teamId !== invite.teamId)
      );
      setDeclined(invite.teamName);
      setConfirmDecline(null);
    } catch {
      setError('Could not decline this invite.');
    } finally {
      setDeclining(null);
    }
  }

  return (
    <>
      <p className="account-card-kicker">Pending</p>
      <h2 className="account-card-heading">Team invites</h2>
      <p className="account-muted">
        When someone invites you to a team, it appears here. Accept an invite to
        join, or decline it.
      </p>

      {loading && <InstrumentLoadingState label="Loading invites" rows={2} />}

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
              <div className="account-invite-actions">
                {confirmDecline === invite.teamId ? (
                  <>
                    <button
                      type="button"
                      className="account-invite-decline is-danger"
                      disabled={declining !== null}
                      onClick={() => void declineInvite(invite)}
                      aria-label={`Confirm decline invite to ${invite.teamName}`}
                    >
                      {declining === invite.teamId
                        ? 'Declining…'
                        : 'Confirm decline'}
                    </button>
                    <button
                      type="button"
                      className="account-invite-decline"
                      disabled={declining !== null}
                      onClick={() => setConfirmDecline(null)}
                      aria-label={`Keep invite to ${invite.teamName}`}
                    >
                      Keep
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="account-invite-decline"
                      disabled={accepting !== null || declining !== null}
                      onClick={() => setConfirmDecline(invite.teamId)}
                      aria-label={`Decline invite to ${invite.teamName}`}
                    >
                      Decline
                    </button>
                    <button
                      type="button"
                      className="btn btn-steel ux-button ux-button--primary"
                      disabled={accepting !== null || declining !== null}
                      onClick={() => void acceptInvite(invite)}
                      aria-label={`Accept invite to ${invite.teamName}`}
                    >
                      {accepting === invite.teamId ? 'Joining…' : 'Accept'}
                    </button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {!loading && !error && invites.length === 0 && (
        <p className="account-muted">
          No pending invites. If someone invited you, check that you signed in
          with the email address that received the invite.
        </p>
      )}

      {joined && (
        <p className="account-notice" role="status">
          You joined {joined}.
        </p>
      )}
      {declined && (
        <p className="account-notice" role="status">
          You declined the invite to {declined}.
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
