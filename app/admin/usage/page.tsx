'use client';

import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import InfoTip from '@/components/InfoTip';
import { useState } from 'react';
import { useAdminSession } from '../AdminContext';
import { useAdminFetch } from '@/lib/admin/useAdminFetch';
import SimpleMetricGrid from '@/components/admin/SimpleMetricGrid';
import BarChart from '@/components/admin/BarChart';
import AdminPanel from '@/components/admin/AdminPanel';
import { formatStorageBytes } from '@/lib/storageQuota';
import type { ChartSeries } from '@/lib/admin/types';

type Snapshot = {
  privacyNote: string;
  activeUsers7d: number;
  surfaces: { today: number; jobs: number; travel: number };
  today: { completed7d: number; created30d: number };
  jobs: { total: number; active30d: number };
  meetings: { thisWeek: number; created30d: number };
  travel: { tripsActive: number; trips30d: number };
};

type StorageSnapshot = {
  privacyNote: string;
  accounts: number;
  usersWithMedia: number;
  usersWarning: number;
  usersCritical: number;
  usersExceeded: number;
  totalUsedBytes: number;
  totalLimitBytes: number;
  mediaObjectCount: number;
  defaultLimitBytes: number;
  generatedAt: string;
};

type Analytics = {
  range: number;
  generatedAt: string;
  signups: { total: number; series: ChartSeries[] };
  activeUsers: { last7: number; inRange: number; series: ChartSeries[] };
  captures: { total: number; series: ChartSeries[] };
  tasksCompleted: { total: number; series: ChartSeries[] };
  meetings: { total: number; series: ChartSeries[] };
  retention: { returningUsers: number; activeUsers: number; rate: number; rate30: number; note: string };
};

const RANGES = [7, 30, 90] as const;

function UsageAnalytics() {
  const { session } = useAdminSession();
  const [range, setRange] = useState(30);
  const { data, loading, error, reload } = useAdminFetch<Analytics>(`/api/admin/analytics?range=${range}`, session?.access_token);

  return (
    <section aria-label="Usage analytics" style={{ display: 'grid', gap: 16 }}>
      <div className="adm-toolbar">
        <div>
          <h2 className="adm-panel-title">Usage analytics</h2>
          <p className="adm-panel-subtitle">Signups, active users, captures, tasks completed, meetings and retention.</p>
        </div>
        <div className="adm-chip-row" role="group" aria-label="Analytics range">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              className={`adm-chip adm-chip-button${range === r ? ' adm-chip-active' : ''}`}
              onClick={() => setRange(r)}
              aria-pressed={range === r}
            >
              {r} days
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="adm-notice adm-notice-error" role="alert">
          {error} <button type="button" className="adm-action-link" onClick={reload} style={{ border: 0, background: 'none', cursor: 'pointer' }}>Try again</button>
        </div>
      )}
      {loading && !data && <div className="adm-panel"><InstrumentLoadingState label="Loading analytics" variant="panel" rows={3} /></div>}

      {data && (
        <>
          <div className="adm-key-grid">
            <div className="adm-key-card"><span className="adm-key-value">{data.signups.total}</span><span className="adm-key-label">Signups</span><span className="adm-key-note">Last {data.range} days</span></div>
            <div className="adm-key-card"><span className="adm-key-value">{data.activeUsers.inRange}</span><span className="adm-key-label">Active users</span><span className="adm-key-note">{data.activeUsers.last7} in the last 7 days</span></div>
            <div className="adm-key-card"><span className="adm-key-value">{data.captures.total}</span><span className="adm-key-label">Captures</span><span className="adm-key-note">Tasks created from Capture</span></div>
            <div className="adm-key-card"><span className="adm-key-value">{data.tasksCompleted.total}</span><span className="adm-key-label">Tasks completed</span><span className="adm-key-note">Last {data.range} days</span></div>
            <div className="adm-key-card"><span className="adm-key-value">{data.meetings.total}</span><span className="adm-key-label">Meetings</span><span className="adm-key-note">Recorded in range</span></div>
            <div className="adm-key-card"><span className="adm-key-value">{data.retention.rate}%</span><span className="adm-key-label">Retention <InfoTip label="About retention">{data.retention.returningUsers} of {data.retention.activeUsers} active users returned · {data.retention.rate30}% over 30 days</InfoTip></span></div>
          </div>

          <div className="adm-grid adm-grid-charts">
            <AdminPanel title="Signups" subtitle={`Accounts created per day, last ${data.range} days`}>
              <BarChart series={data.signups.series} tone="moss" height={84} emptyLabel="No signups in this window" />
            </AdminPanel>
            <AdminPanel title="Active users" subtitle="Distinct users with task activity per day">
              <BarChart series={data.activeUsers.series} height={84} emptyLabel="No task activity in this window" />
            </AdminPanel>
            <AdminPanel title="Captures" subtitle="Tasks created from Capture per day">
              <BarChart series={data.captures.series} height={84} emptyLabel="No captures in this window" />
            </AdminPanel>
            <AdminPanel title="Tasks completed" subtitle="Tasks finished per day">
              <BarChart series={data.tasksCompleted.series} tone="moss" height={84} emptyLabel="No completed tasks in this window" />
            </AdminPanel>
            <AdminPanel title="Meetings" subtitle="Meetings recorded per day">
              <BarChart series={data.meetings.series} height={84} emptyLabel="No meetings in this window" />
            </AdminPanel>
            <AdminPanel title="Retention" subtitle="Returning users and 30-day retention">
              <InfoTip label="About retention">{data.retention.note}</InfoTip>
              <div className="adm-stat-row">
                <div className="adm-stat"><span className="adm-stat-value">{data.retention.rate}%</span><span className="adm-stat-label">Returning in range</span></div>
                <div className="adm-stat"><span className="adm-stat-value">{data.retention.rate30}%</span><span className="adm-stat-label">30-day retention</span></div>
              </div>
            </AdminPanel>
          </div>
        </>
      )}
    </section>
  );
}

export default function AdminUsagePage() {
  const { session } = useAdminSession();
  const { data, loading, error } = useAdminFetch<Snapshot>(
    '/api/admin/product-snapshot',
    session?.access_token
  );
  const {
    data: storage,
    loading: storageLoading,
    error: storageError,
  } = useAdminFetch<StorageSnapshot>('/api/admin/storage-snapshot', session?.access_token);

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <div className="adm-page-title">Usage <InfoTip label="About usage">Cross-product usage — active users and surface activity. No per-user breakdowns.</InfoTip></div>
        </div>
      </div>

      <UsageAnalytics />

      <section className="adm-panel" aria-label="Product snapshot">
        <h2 className="adm-panel-title">Product snapshot</h2>
        {loading && !data && <InstrumentLoadingState label="Loading usage" variant="panel" rows={3} />}
        {error && <p className="adm-error" role="alert">{error}</p>}
        {data && (
          <>
            <SimpleMetricGrid
              cells={[
                { label: 'Active users (7d)', value: String(data.activeUsers7d), note: 'Task created or completed' },
                { label: 'Today surface events', value: String(data.surfaces.today) },
                { label: 'Jobs surface events', value: String(data.surfaces.jobs) },
                { label: 'Travel surface events', value: String(data.surfaces.travel) },
                { label: 'Tasks completed 7d', value: String(data.today.completed7d) },
                { label: 'Tasks created 30d', value: String(data.today.created30d) },
                { label: 'Jobs total', value: String(data.jobs.total) },
                { label: 'Jobs active 30d', value: String(data.jobs.active30d) },
                { label: 'Meetings this week', value: String(data.meetings.thisWeek) },
                { label: 'Trips active', value: String(data.travel.tripsActive) },
              ]}
            />
            <InfoTip label="About usage privacy">{data.privacyNote}</InfoTip>
          </>
        )}
      </section>

      <section className="adm-panel" aria-label="Hosted file storage">
        <h2 className="adm-panel-title">Hosted file storage (system) <InfoTip label="About storage numbers">Aggregate Dokkit-hosted media only. No individual accounts or file contents.</InfoTip></h2>
        {storageError && <p className="adm-error" role="alert">{storageError}</p>}
        {storageLoading && !storage && <InstrumentLoadingState label="Loading storage" variant="panel" rows={3} />}
        {storage && (
          <>
            <SimpleMetricGrid
              cells={[
                { label: 'Total used', value: formatStorageBytes(storage.totalUsedBytes), note: 'Sum of account usage counters' },
                { label: 'Media objects', value: String(storage.mediaObjectCount), note: 'meeting_media rows' },
                { label: 'Accounts with media', value: String(storage.usersWithMedia) },
                { label: 'Default limit / account', value: formatStorageBytes(storage.defaultLimitBytes) },
                { label: 'Near limit (≥80%)', value: String(storage.usersWarning) },
                { label: 'Critical (≥95%)', value: String(storage.usersCritical) },
                { label: 'At or over limit', value: String(storage.usersExceeded) },
                { label: 'Accounts metered', value: String(storage.accounts) },
              ]}
            />
            <p className="adm-empty-note" style={{ marginTop: 8 }}>{storage.privacyNote}</p>
          </>
        )}
      </section>
    </div>
  );
}
