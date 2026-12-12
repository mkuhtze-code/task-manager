'use client';

import { useState } from 'react';
import TeamInvites from './TeamInvites';
import YourTeams from './YourTeams';

/**
 * The Teams section of Account. An accepted invite reloads the active list, so
 * the team moves from the invite card to the team card.
 */
export default function TeamsPanel() {
  const [refreshKey, setRefreshKey] = useState(0);

  return (
    <>
      <section className="account-card account-card--wide">
        <YourTeams refreshKey={refreshKey} />
      </section>
      <section className="account-card account-card--wide">
        <TeamInvites onAccepted={() => setRefreshKey((key) => key + 1)} />
      </section>
    </>
  );
}
