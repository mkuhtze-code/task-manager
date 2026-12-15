'use client';

import AppHeader from '@/components/AppHeader';
import TeamHomeView from '@/components/teams/TeamHomeView';
import './teams-home.css';

export default function TeamsHomePage() {
  return (
    <div className="teams-portal">
      <AppHeader title="Teams" utilityDoneHref="/" />
      <main className="teams-portal__main">
        <TeamHomeView />
      </main>
    </div>
  );
}
