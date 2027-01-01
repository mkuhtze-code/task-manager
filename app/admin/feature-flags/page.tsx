'use client';

import InfoTip from '@/components/InfoTip';

import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { useCallback, useEffect, useState } from 'react';
import { useAdminSession } from '../AdminContext';
import { apiUrl } from '@/lib/authedFetch';

type Flag = { key: string; label: string; description: string; enabled: boolean; updatedAt: string | null };
type FlagsResponse = { flags: Flag[]; persisted: boolean; note: string; generatedAt: string };

export default function AdminFeatureFlagsPage() {
  const { session } = useAdminSession();
  const [flags, setFlags] = useState<Flag[]>([]);
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!session?.access_token) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(apiUrl('/api/admin/feature-flags'), {
        headers: { Authorization: `Bearer ${session.access_token}` },
        cache: 'no-store',
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Could not load feature flags.');
      const typed = payload as FlagsResponse;
      setFlags(typed.flags || []);
      setNote(typed.note || '');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load feature flags.');
    } finally {
      setLoading(false);
    }
  }, [session]);

  useEffect(() => {
    load();
  }, [load]);

  async function toggle(flag: Flag) {
    if (!session?.access_token) return;
    setBusy(flag.key);
    setNotice(null);
    try {
      const res = await fetch(apiUrl('/api/admin/feature-flags'), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ key: flag.key, enabled: !flag.enabled }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not save the flag.');
      setNotice({ kind: 'success', text: `${flag.label} is now ${!flag.enabled ? 'On' : 'Off'}. The change is recorded in the audit log.` });
      await load();
    } catch (e) {
      setNotice({ kind: 'error', text: e instanceof Error ? e.message : 'Could not save the flag.' });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <div className="adm-page-title">Feature flags <InfoTip label="About feature flags">Flags with a real effect in the app. Changing a flag needs an owner and is recorded in the audit log.</InfoTip></div>
        </div>
      </div>

      {notice && <div className={`adm-notice adm-notice-${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>{notice.text}</div>}
      {error && <div className="adm-notice adm-notice-error" role="alert">{error}</div>}
      {loading && flags.length === 0 && <div className="adm-panel"><InstrumentLoadingState label="Loading flags" variant="panel" rows={3} /></div>}

      {flags.length === 0 && !loading && !error && (
        <div className="adm-panel">
          <h2 className="adm-panel-title">No feature flags</h2>
          <p className="adm-empty-note">No flags are stored yet.</p>
        </div>
      )}

      {flags.map((flag) => (
        <section key={flag.key} className="adm-panel" aria-label={flag.label}>
          <div className="adm-panel-head">
            <div>
              <h2 className="adm-panel-title">{flag.label} <InfoTip label={`About ${flag.label}`}>{flag.description}</InfoTip></h2>
            </div>
            <button
              type="button"
              className="adm-switch"
              onClick={() => toggle(flag)}
              disabled={busy === flag.key}
              aria-pressed={flag.enabled}
              aria-label={`${flag.label}: ${flag.enabled ? 'On' : 'Off'}`}
            >
              <span className={`adm-switch-track${flag.enabled ? ' adm-switch-track-on' : ''}`}>
                <span className="adm-switch-knob" />
              </span>
              {busy === flag.key ? 'Saving…' : flag.enabled ? 'On' : 'Off'}
            </button>
          </div>
          <div className="adm-row-meta">
            Key: <code>{flag.key}</code>
            {flag.updatedAt ? ` · Updated ${new Date(flag.updatedAt).toLocaleString()}` : ''}
          </div>
        </section>
      ))}

      {note && <p className="adm-empty-note">{note}</p>}
    </div>
  );
}
