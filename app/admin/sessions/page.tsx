'use client';

import InfoTip from '@/components/InfoTip';

/**
 * Session listing would require Auth Admin APIs that expose device/IP-level
 * data. Until there is a clear retention and purpose policy, this page stays
 * intentionally empty of live session rows.
 */
export default function AdminSessionsPage() {
  return (
    <div style={{ marginTop: 'var(--space-4)' }}>
      <div className="settings-panel" style={{ margin: 0 }}>
        <strong style={{ fontSize: 13 }}>
          Sessions not listed{' '}
          <InfoTip label="About session listing">
            Active session inventories (devices, IPs, last seen) are not exposed in Admin yet. This needs a defined retention and purpose policy. Terminating an account signs the user out globally on the Users page. Privileged routes reject terminated accounts. Admin membership is listed under Admin Access.
          </InfoTip>
        </strong>
      </div>
    </div>
  );
}
