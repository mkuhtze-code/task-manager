'use client';

import { useState } from 'react';
import TeamInvites from './TeamInvites';
import YourTeams from './YourTeams';
import { notifyTeamsChanged } from './teams/TeamNavProvider';

/**
 * The Teams section of Account. An accepted invite or a new team reloads the
 * active list, so the invite card and the team list stay in step.
 */
export default function TeamsPanel() {
  const [refreshKey, setRefreshKey] = useState(0);

  return (
    <>
      <section className="account-card account-card--wide">
        <YourTeams
          refreshKey={refreshKey}
          onCreated={() => {
            setRefreshKey((key) => key + 1);
            notifyTeamsChanged();
          }}
        />
      </section>
      <section className="account-card account-card--wide">
        <TeamInvites
          onAccepted={() => {
            setRefreshKey((key) => key + 1);
            notifyTeamsChanged();
          }}
        />
      </section>
    </>
  );
}
