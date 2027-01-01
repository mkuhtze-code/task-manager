'use client';

import InfoTip from '@/components/InfoTip';

import { useAdminSession } from '../AdminContext';
import { useAdminFetch } from '@/lib/admin/useAdminFetch';
import SimpleMetricGrid from '@/components/admin/SimpleMetricGrid';

type Snapshot = {
  privacyNote: string;
  jobs: { total: number; created30d: number; active30d: number };
};

export default function AdminJobsPage() {
  const { session } = useAdminSession();
  const { data, loading, error } = useAdminFetch<Snapshot>('/api/admin/product-snapshot', session?.access_token);

  if (loading) return null;

  return (
    <div style={{ marginTop: 'var(--space-4)' }}>
      <p style={{ fontSize: 13, color: 'var(--ink-muted)', marginBottom: 12 }}>
        Jobs <InfoTip label="About jobs numbers">Aggregate job containers only. No job names, clients or locations.</InfoTip>
      </p>
      {error && <p style={{ color: 'var(--danger)', fontSize: 13 }}>{error}</p>}
      {data && (
        <>
          <SimpleMetricGrid
            cells={[
              { label: 'Total jobs', value: String(data.jobs.total) },
              { label: 'Created 30d', value: String(data.jobs.created30d) },
              {
                label: 'With task activity 30d',
                value: String(data.jobs.active30d),
                note: 'Jobs that had a task created in the last 30 days',
              },
            ]}
          />
          <InfoTip label="About jobs privacy">{data.privacyNote}</InfoTip>
        </>
      )}
    </div>
  );
}
