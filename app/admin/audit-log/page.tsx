'use client';

import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { ShimmerText } from '@/lib/ui/motion';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAdminSession } from '../AdminContext';
import { apiUrl } from '@/lib/authedFetch';
import { formatRelative } from '@/components/admin/format';

const FILTERS = [
  'all', 'users', 'teams', 'plans', 'credits', 'announcements', 'settings', 'flags',
  'feedback', 'activity', 'overview', 'fcm', 'errors', 'audit', 'admin_access',
] as const;
type FilterKey = (typeof FILTERS)[number];

const FILTER_LABELS: Record<FilterKey, string> = {
  all: 'All', users: 'Users', teams: 'Teams', plans: 'Plans', credits: 'Credits',
  announcements: 'Announcements', settings: 'Settings', flags: 'Flags', feedback: 'Feedback',
  activity: 'Activity', overview: 'Overview', fcm: 'FCM', errors: 'Errors', audit: 'Audit', admin_access: 'Admin access',
};

const ACTION_LABELS: Record<string, string> = {
  'users.list': 'Listed users',
  'users.view': 'Viewed a user',
  'users.status_change': 'Changed account status',
  'users.role_change': 'Changed a role',
  'users.plan_change': 'Changed a plan',
  'users.delete': 'Deleted a user',
  'users.signin_link': 'Created a sign-in link',
  'users.export': 'Exported user data',
  'users.data_view': 'Viewed user data (read-only)',
  'feedback.list': 'Opened feedback inbox',
  'feedback.reply': 'Replied to feedback',
  'activity.list': 'Viewed activity feed',
  'overview.view': 'Viewed overview',
  'fcm.test_send': 'Sent FCM test',
  'errors.list': 'Listed errors',
  'errors.resolve': 'Toggled error resolved',
  'audit.list': 'Viewed audit log',
  'admin_access.list': 'Viewed admin membership',
  'teams.list': 'Listed teams',
  'teams.view': 'Viewed a team',
  'teams.member_remove': 'Removed a team member',
  'teams.invite_cancel': 'Cancelled a team invite',
  'teams.member_role': 'Changed a team member role',
  'plans.list': 'Viewed plans',
  'plans.update': 'Updated a plan',
  'credits.list': 'Viewed credits',
  'credits.adjust': 'Adjusted a credit balance',
  'analytics.view': 'Viewed usage analytics',
  'settings.view': 'Viewed system settings',
  'settings.update': 'Updated a system setting',
  'flags.list': 'Viewed feature flags',
  'flags.update': 'Changed a feature flag',
  'pricing.view': 'Viewed website pricing',
  'pricing.update': 'Updated website pricing',
  'announcements.list': 'Viewed announcements',
  'announcements.create': 'Created an announcement',
  'announcements.update': 'Updated an announcement',
  'announcements.delete': 'Deleted an announcement',
  'search.query': 'Searched the admin console',
};

type AuditEvent = {
  id: string;
  action: string;
  actorId: string | null;
  actorLabel: string;
  targetType: string | null;
  targetId: string | null;
  targetLabel: string | null;
  before: unknown;
  after: unknown;
  metadata: Record<string, unknown> | null;
  createdAt: string;
};

type AuditResponse = {
  events: AuditEvent[];
  total: number;
  offset: number;
  limit: number;
  hasMore: boolean;
  filter: FilterKey;
  generatedAt: string;
};

const PAGE_SIZE = 50;

export default function AdminAuditLogPage() {
  const { session } = useAdminSession();
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [actor, setActor] = useState('');
  const [targetType, setTargetType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [generatedAt, setGeneratedAt] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const inFlight = useRef(false);

  const buildParams = useCallback(
    (offset: number) => {
      const params = new URLSearchParams({ filter, offset: String(offset), limit: String(PAGE_SIZE) });
      if (actor.trim()) params.set('actor', actor.trim());
      if (targetType.trim()) params.set('targetType', targetType.trim());
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      return params;
    },
    [filter, actor, targetType, from, to]
  );

  const load = useCallback(
    async (opts: { offset: number; append?: boolean }) => {
      if (inFlight.current || !session?.access_token) return;
      inFlight.current = true;
      if (opts.append) setLoadingMore(true);
      else setLoading(true);
      setError('');
      try {
        const res = await fetch(apiUrl(`/api/admin/audit-log?${buildParams(opts.offset)}`), {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: 'no-store',
        });
        if (!res.ok) throw new Error(res.status === 403 ? 'Not authorized.' : `Request failed (${res.status})`);
        const payload = (await res.json()) as AuditResponse;
        setEvents((prev) => (opts.append ? [...prev, ...payload.events] : payload.events));
        setTotal(payload.total);
        setHasMore(payload.hasMore);
        setGeneratedAt(payload.generatedAt);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not load the audit log.');
      } finally {
        setLoading(false);
        setLoadingMore(false);
        inFlight.current = false;
      }
    },
    [session, buildParams]
  );

  useEffect(() => {
    const t = setTimeout(() => load({ offset: 0 }), 150);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <div className="adm-page-title">Audit log</div>
          <p className="adm-page-description">
            Every admin action: who, what, target, when, and the value before and after. Read-only. Actor emails are masked.
          </p>
        </div>
        <div className="adm-page-head-right">
          <span className="adm-updated" title={generatedAt ? new Date(generatedAt).toLocaleString() : undefined}>
            {generatedAt ? `Updated ${formatClock(generatedAt)}` : ''}
          </span>
          <button
            className="adm-refresh"
            onClick={() => load({ offset: 0 })}
            disabled={loading || loadingMore}
            title="Refresh now"
            aria-label="Refresh audit log"
          >
            <RefreshGlyph spinning={loading || loadingMore} />
          </button>
        </div>
      </div>

      <div className="adm-panel">
        <div className="adm-btn-row" style={{ alignItems: 'flex-end' }}>
          <label className="adm-field">
            <span className="adm-field-label">Actor email</span>
            <input className="adm-input" value={actor} onChange={(e) => setActor(e.target.value)} placeholder="Part of an email" aria-label="Filter by actor email" />
          </label>
          <label className="adm-field">
            <span className="adm-field-label">Target type</span>
            <select className="adm-select" value={targetType} onChange={(e) => setTargetType(e.target.value)} aria-label="Filter by target type">
              <option value="">Any target</option>
              <option value="user">User</option>
              <option value="team">Team</option>
              <option value="plan">Plan</option>
              <option value="flag">Flag</option>
              <option value="announcement">Announcement</option>
              <option value="setting">Setting</option>
            </select>
          </label>
          <label className="adm-field">
            <span className="adm-field-label">From</span>
            <input className="adm-input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" />
          </label>
          <label className="adm-field">
            <span className="adm-field-label">To</span>
            <input className="adm-input" type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" />
          </label>
          <button
            type="button"
            className="adm-btn adm-btn-quiet"
            onClick={() => { setActor(''); setTargetType(''); setFrom(''); setTo(''); setFilter('all'); }}
          >
            Reset
          </button>
        </div>
        <div className="adm-toolbar">
          <div className="adm-chip-row" role="group" aria-label="Filter by action family">
            {FILTERS.map((key) => (
              <button
                key={key}
                className={`adm-chip adm-chip-button${filter === key ? ' adm-chip-active' : ''}`}
                onClick={() => setFilter(key)}
                aria-pressed={filter === key}
              >
                {FILTER_LABELS[key]}
              </button>
            ))}
          </div>
          {!loading && <span className="adm-toolbar-count">{total} {total === 1 ? 'event' : 'events'}</span>}
        </div>
      </div>

      {error ? (
        <div className="adm-panel">
          <h2 className="adm-panel-title">Could not load audit log</h2>
          <p className="adm-error" role="alert">{error}</p>
        </div>
      ) : loading && events.length === 0 ? (
        <div className="adm-panel">
          <h2 className="adm-panel-title">Loading audit log…</h2>
          <InstrumentLoadingState label="Loading audit log" variant="panel" rows={3} />
        </div>
      ) : events.length === 0 ? (
        <div className="adm-panel">
          <h2 className="adm-panel-title">No audit events match</h2>
          <p className="adm-empty-note">Events appear here when an admin changes a user, team, plan, flag, announcement or setting.</p>
        </div>
      ) : (
        <div className="adm-panel">
          <ul className="adm-feed">
            {events.map((e) => {
              const open = expandedId === e.id;
              const hasDetail = Boolean(e.before !== null || e.after !== null || e.metadata);
              return (
                <li key={e.id} className="adm-feed-item">
                  <span className="adm-feed-dot" aria-hidden />
                  <div className="adm-feed-body">
                    <div className="adm-feed-title">{ACTION_LABELS[e.action] || e.action}</div>
                    <div className="adm-feed-detail">
                      {e.actorLabel}
                      {e.targetType ? ` · ${e.targetType}` : ''}
                      {e.targetLabel ? ` ${e.targetLabel}` : e.targetId ? ` ${shortId(e.targetId)}` : ''}
                    </div>
                    <div className="adm-feed-meta">
                      <span className="adm-feed-type">{e.action}</span>
                      <span>{formatRelative(e.createdAt)}</span>
                      <span>
                        {new Date(e.createdAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
                      </span>
                      {hasDetail && (
                        <button
                          type="button"
                          className="adm-action-link"
                          style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer' }}
                          aria-expanded={open}
                          onClick={() => setExpandedId(open ? null : e.id)}
                        >
                          {open ? 'Hide change' : 'Before and after'}
                        </button>
                      )}
                    </div>
                    {open && (
                      <div className="adm-detail-grid" style={{ marginTop: 8 }}>
                        <div>
                          <div className="adm-subheading">Before</div>
                          <pre className="adm-pre">{e.before === null ? '—' : JSON.stringify(sanitizeMeta(e.before), null, 2)}</pre>
                        </div>
                        <div>
                          <div className="adm-subheading">After</div>
                          <pre className="adm-pre">{e.after === null ? '—' : JSON.stringify(sanitizeMeta(e.after), null, 2)}</pre>
                        </div>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {hasMore && (
            <button type="button" className="adm-btn adm-btn-quiet" onClick={() => load({ offset: events.length, append: true })} disabled={loadingMore}>
              {loadingMore ? <ShimmerText>Loading…</ShimmerText> : `Show more (${total - events.length} remaining)`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function shortId(id: string) {
  return id.length > 12 ? `${id.slice(0, 8)}…` : id;
}

function sanitizeMeta(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sanitizeMeta);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = /token|secret|password|authorization|link/i.test(k) ? '[redacted]' : sanitizeMeta(v);
    }
    return out;
  }
  return value;
}

function formatClock(iso: string) {
  return new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

function RefreshGlyph({ spinning }: { spinning: boolean }) {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      style={spinning ? { animation: 'spin 0.9s linear infinite' } : undefined}
      aria-hidden
    >
      <path d="M21 12a9 9 0 1 1-2.6-6.4M21 3v6h-6" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
