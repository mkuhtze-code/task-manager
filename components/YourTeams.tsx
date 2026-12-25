'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { authedGet } from '@/lib/authedFetch';
import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import CreateTeamForm from './CreateTeamForm';
import type { ActiveTeam } from '@/lib/teams/readModel';

type TeamListResponse = {
  teams?: ActiveTeam[];
  error?: string;
};

const ROLE_TEXT: Record<ActiveTeam['role'], string> = {
  owner: 'You are the owner.',
  admin: 'You are an admin.',
  member: 'You are a member.',
};

/**
 * Teams the caller owns or actively belongs to. A new key reloads the list
 * after an invite is accepted or a team is created, so the new row appears
 * without a reload.
 */
export default function YourTeams({
  refreshKey = 0,
  onCreated,
}: {
  refreshKey?: number;
  onCreated?: () => void;
}) {
  const [teams, setTeams] = useState<ActiveTeam[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let cancelled = false;
    setError('');
    authedGet<TeamListResponse>('/api/teams')
      .then((res) => {
        if (cancelled) return;
        if (!res.ok) {
          setError(res.data.error || 'Could not load your teams.');
          return;
        }
        setTeams(res.data.teams ?? []);
      })
      .catch(() => {
        if (!cancelled) setError('Could not load your teams.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  return (
    <>
      <p className="account-card-kicker">Teams</p>
      <h2 className="account-card-heading">Your teams</h2>
      <p className="account-muted">
        Teams you own or belong to appear here.
      </p>

      {loading && <InstrumentLoadingState label="Loading teams" rows={2} />}

      {!loading && teams.length > 0 && (
        <ul className="account-team-list">
          {teams.map((team) => (
            <li key={team.teamId} className="account-team">
              <Link
                href={`/teams/${team.teamId}`}
                className="account-team-main"
              >
                <strong className="account-team-name">{team.teamName}</strong>
                <span className="account-team-role">{ROLE_TEXT[team.role]}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {!loading && !error && teams.length === 0 && (
        <p className="account-muted">You are not in a team yet.</p>
      )}

      {error && (
        <p className="account-error" role="alert">
          {error}
        </p>
      )}

      {notice ? (
        <p className="account-notice" role="status">
          {notice}
        </p>
      ) : null}

      <CreateTeamForm
        onCreated={(name) => {
          setNotice(`${name} is ready.`);
          onCreated?.();
        }}
      />
    </>
  );
}
