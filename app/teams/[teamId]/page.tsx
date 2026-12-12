'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import AppHeader from '@/components/AppHeader';
import TeamDetailView from '@/components/TeamDetailView';
import { authedGet } from '@/lib/authedFetch';
import type { TeamDetail } from '@/lib/teams/readModel';
import './team.css';

type TeamResponse = { team?: TeamDetail; error?: string };

export default function TeamPage() {
  const params = useParams<{ teamId: string }>();
  const teamId = params.teamId;
  const [team, setTeam] = useState<TeamDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    authedGet<TeamResponse>(`/api/teams/${teamId}`)
      .then((res) => {
        if (cancelled) return;
        if (!res.ok) {
          setError(res.data.error || 'Could not load this team.');
          return;
        }
        setTeam(res.data.team ?? null);
      })
      .catch(() => {
        if (!cancelled) setError('Could not load this team.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [teamId]);

  return (
    <div className="app-shell account-portal team-portal">
      <AppHeader title="Team" utilityDoneHref="/account" />
      <main className="team-screen">
        {loading && <p className="account-muted">Loading team…</p>}
        {error && (
          <p className="team-error" role="alert">
            {error}
          </p>
        )}
        {team && <TeamDetailView team={team} onChange={setTeam} />}
      </main>
    </div>
  );
}
