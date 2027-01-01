'use client';

import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { useCallback, useEffect, useState } from 'react';
import { useAdminSession } from '../AdminContext';
import { apiUrl } from '@/lib/authedFetch';
import { useErrorShake } from '@/lib/ui/motion';
import InfoTip from '@/components/InfoTip';

type Setting = { key: string; value: Record<string, unknown>; description: string; updatedAt: string | null };
type SettingsResponse = {
  settings: Setting[];
  persisted: boolean;
  posture: {
    planGatesOpen: boolean;
    billingGateEnforced?: boolean;
    planGatesFlag: string;
    billingGateNote: string;
    services: Record<string, boolean>;
    secretsNote: string;
  };
  generatedAt: string;
};

const SERVICE_LABELS: Record<string, string> = {
  pushConfigured: 'Push notifications (VAPID)',
  rateLimitConfigured: 'Rate limiting (Upstash Redis)',
  stripeConfigured: 'Stripe',
  mapsConfigured: 'Google Maps',
  emailConfigured: 'Email (Resend)',
};

export default function AdminSystemSettingsPage() {
  const { session } = useAdminSession();
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const errorShake = useErrorShake(error);
  const [seats, setSeats] = useState('5');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const noticeShake = useErrorShake(notice?.kind === 'error' ? notice.text : '');

  const load = useCallback(async () => {
    if (!session?.access_token) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(apiUrl('/api/admin/system-settings'), {
        headers: { Authorization: `Bearer ${session.access_token}` },
        cache: 'no-store',
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Could not load system settings.');
      setData(payload as SettingsResponse);
      const seatSetting = (payload.settings || []).find((s: Setting) => s.key === 'team_seats_per_team');
      const val = seatSetting?.value?.value;
      if (val !== undefined) setSeats(String(val));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load system settings.');
    } finally {
      setLoading(false);
    }
  }, [session]);

  useEffect(() => {
    load();
  }, [load]);

  async function saveSeats() {
    if (!session?.access_token) return;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch(apiUrl('/api/admin/system-settings'), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ key: 'team_seats_per_team', value: Number(seats) }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not save the setting.');
      setNotice({ kind: 'success', text: 'Team seat limit saved. The change is recorded in the audit log.' });
      await load();
    } catch (e) {
      setNotice({ kind: 'error', text: e instanceof Error ? e.message : 'Could not save the setting.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <div className="adm-page-title">System settings <InfoTip label="About system settings">Limits and service status. Secrets stay in environment variables and are never shown here.</InfoTip></div>
        </div>
        <div className="adm-page-head-right">
          <span className={`adm-badge ${data?.posture.planGatesOpen ? 'adm-badge-warn' : 'adm-badge-ok'}`}>
            {data?.posture.planGatesOpen ? 'Billing gate off' : 'Billing gate on'}
          </span>
        </div>
      </div>

      {notice && <div className={`adm-notice adm-notice-${notice.kind}${notice.kind === 'error' ? ` ${noticeShake}` : ''}`} role={notice.kind === 'error' ? 'alert' : 'status'}>{notice.text}</div>}
      {error && <div className={`adm-notice adm-notice-error ${errorShake}`} role="alert">{error}</div>}
      {loading && !data && <div className="adm-panel"><InstrumentLoadingState label="Loading settings" variant="panel" rows={3} /></div>}

      {data && (
        <>
          {!data.persisted && (
            <div className="adm-notice adm-notice-info">Showing built-in defaults. Apply the admin console migrations to save changes.</div>
          )}

          <section className="adm-panel" aria-label="Limits">
            <h2 className="adm-panel-title">Limits <InfoTip label="About changing limits">Changes need an owner. Every change records the value before and after.</InfoTip></h2>
            <div className="adm-btn-row" style={{ alignItems: 'flex-end' }}>
              <label className="adm-field">
                <span className="adm-field-label">Team seats per team on a paid plan</span>
                <input
                  className="adm-input"
                  type="number"
                  min={0}
                  max={50}
                  value={seats}
                  onChange={(e) => setSeats(e.target.value)}
                  aria-label="Team seats per team on a paid plan"
                  style={{ width: 140 }}
                />
              </label>
              <button type="button" className="adm-btn adm-btn-primary" onClick={saveSeats} disabled={busy}>
                {busy ? 'Saving…' : 'Save seat limit'}
              </button>
            </div>
            <ul className="adm-rows">
              {data.settings.map((s) => (
                <li key={s.key} className="adm-row adm-row-stack">
                  <span className="adm-row-primary">{s.key}</span>
                  <span className="adm-row-meta">{s.description}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="adm-panel" aria-label="Service posture">
            <h2 className="adm-panel-title">Service posture <InfoTip label="About service posture">Read-only. Shows whether a service is configured, never a key value.</InfoTip></h2>
            <ul className="adm-rows">
              <li className="adm-row">
                <span className="adm-row-primary">Billing gate ({data.posture.planGatesFlag})</span>
                <span className={`adm-badge ${data.posture.planGatesOpen ? 'adm-badge-warn' : 'adm-badge-ok'}`}>
                  {data.posture.planGatesOpen ? 'Off (gates open)' : 'On (gates enforced)'}
                </span>
              </li>
              {Object.entries(data.posture.services).map(([key, on]) => (
                <li key={key} className="adm-row">
                  <span className="adm-row-primary">{SERVICE_LABELS[key] || key}</span>
                  <span className={`adm-badge ${on ? 'adm-badge-ok' : ''}`}>{on ? 'Configured' : 'Not configured'}</span>
                </li>
              ))}
            </ul>
            <p className="adm-empty-note">{data.posture.billingGateNote} {data.posture.secretsNote}</p>
          </section>
        </>
      )}
    </div>
  );
}
