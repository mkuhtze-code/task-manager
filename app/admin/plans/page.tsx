'use client';

import InfoTip from '@/components/InfoTip';

import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { useCallback, useEffect, useState } from 'react';
import { useAdminSession } from '../AdminContext';
import { apiUrl } from '@/lib/authedFetch';

type Entitlement = { feature: string; enabled: boolean; limitValue: number | null };
type Plan = { key: string; name: string; summary: string; tier: string; active: boolean; sortOrder: number; entitlements: Entitlement[] };
type PlansResponse = { plans: Plan[]; persisted: boolean; billingGate: string; note: string; generatedAt: string };
type CreditBalance = { userId: string; email: string | null; balance: number; updatedAt: string };
type LedgerRow = { id: string; userId: string; email: string | null; delta: number; reason: string; actorEmail: string | null; createdAt: string };
type CreditsResponse = { persisted: boolean; balances: CreditBalance[]; ledger: LedgerRow[]; note: string };
type UserOption = { id: string; email: string | null; plan: string };

const FEATURE_LABELS: Record<string, string> = {
  jobs: 'Jobs',
  meetings: 'Meetings',
  travel: 'Travel',
  calendar: 'Calendar',
  team: 'Team',
};

export default function AdminPlansPage() {
  const { session } = useAdminSession();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [note, setNote] = useState('');
  const [persisted, setPersisted] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Plan>>({});

  const [balances, setBalances] = useState<CreditBalance[]>([]);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [creditsNote, setCreditsNote] = useState('');
  const [users, setUsers] = useState<UserOption[]>([]);
  const [creditUser, setCreditUser] = useState('');
  const [delta, setDelta] = useState('');
  const [reason, setReason] = useState('');

  const headers = useCallback(
    (json = false): HeadersInit => ({
      ...(json ? { 'Content-Type': 'application/json' } : {}),
      Authorization: `Bearer ${session.access_token}`,
    }),
    [session]
  );

  const loadCredits = useCallback(async () => {
    try {
      const res = await fetch(apiUrl('/api/admin/credits'), { headers: headers(), cache: 'no-store' });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || 'Could not load credits.');
      setBalances(payload.balances || []);
      setLedger(payload.ledger || []);
      setCreditsNote(payload.note || '');
    } catch (e) {
      setNotice({ kind: 'error', text: e instanceof Error ? e.message : 'Could not load credits.' });
    }
  }, [headers]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [plansRes, usersRes] = await Promise.all([
        fetch(apiUrl('/api/admin/plans'), { headers: headers(), cache: 'no-store' }),
        fetch(apiUrl('/api/admin/users?pageSize=100&sort=email&dir=asc'), { headers: headers(), cache: 'no-store' }),
      ]);
      const payload = await plansRes.json();
      if (!plansRes.ok) throw new Error(payload.error || 'Could not load plans.');
      const typed = payload as PlansResponse;
      setPlans(typed.plans || []);
      setNote(typed.note || '');
      setPersisted(typed.persisted !== false);
      const map: Record<string, Plan> = {};
      for (const p of typed.plans || []) map[p.key] = JSON.parse(JSON.stringify(p));
      setDrafts(map);
      if (usersRes.ok) {
        const u = await usersRes.json();
        setUsers(u.users || []);
      }
      await loadCredits();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load plans.');
    } finally {
      setLoading(false);
    }
  }, [headers, loadCredits]);

  useEffect(() => {
    load();
  }, [load]);

  function updateDraft(key: string, patch: Partial<Plan>) {
    setDrafts((cur) => ({ ...cur, [key]: { ...cur[key], ...patch } }));
  }

  function updateEntitlement(key: string, feature: string, patch: Partial<Entitlement>) {
    setDrafts((cur) => ({
      ...cur,
      [key]: {
        ...cur[key],
        entitlements: cur[key].entitlements.map((e) => (e.feature === feature ? { ...e, ...patch } : e)),
      },
    }));
  }

  async function savePlan(key: string) {
    const draft = drafts[key];
    if (!draft) return;
    setBusy(`plan-${key}`);
    setNotice(null);
    try {
      const res = await fetch(apiUrl(`/api/admin/plans/${key}`), {
        method: 'PUT',
        headers: headers(true),
        body: JSON.stringify({
          name: draft.name,
          summary: draft.summary,
          active: draft.active,
          entitlements: draft.entitlements,
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not save the plan.');
      setNotice({ kind: 'success', text: `${draft.name} saved. Changes are recorded in the audit log.` });
      await load();
    } catch (e) {
      setNotice({ kind: 'error', text: e instanceof Error ? e.message : 'Could not save the plan.' });
    } finally {
      setBusy(null);
    }
  }

  async function adjustCredits() {
    if (!creditUser) {
      setNotice({ kind: 'error', text: 'Choose a user first.' });
      return;
    }
    setBusy('credits');
    setNotice(null);
    try {
      const res = await fetch(apiUrl(`/api/admin/credits/${creditUser}`), {
        method: 'POST',
        headers: headers(true),
        body: JSON.stringify({ delta: Number(delta), reason }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not adjust the balance.');
      setNotice({ kind: 'success', text: `Balance updated to ${payload.balance}.` });
      setDelta('');
      setReason('');
      await loadCredits();
    } catch (e) {
      setNotice({ kind: 'error', text: e instanceof Error ? e.message : 'Could not adjust the balance.' });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <div className="adm-page-title">Plans and credits <InfoTip label="About plans and credits">Plan definitions, entitlements and credit balances. The billing gate is on: paid surfaces need a Dokkit plan.</InfoTip></div>
        </div>
        <div className="adm-page-head-right">
          <span className="adm-badge adm-badge-ok">Billing gate on</span>
        </div>
      </div>

      {notice && <div className={`adm-notice adm-notice-${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'}>{notice.text}</div>}
      {!persisted && (
        <div className="adm-notice adm-notice-info">
          Showing the built-in defaults. Apply the admin console migrations to save changes.
        </div>
      )}
      {error && <div className="adm-notice adm-notice-error" role="alert">{error}</div>}

      {loading && plans.length === 0 && <div className="adm-panel"><InstrumentLoadingState label="Loading plans" variant="panel" rows={3} /></div>}

      <div className="adm-action-grid">
        {plans.map((plan) => {
          const draft = drafts[plan.key] || plan;
          return (
            <section key={plan.key} className="adm-panel" aria-label={`${plan.name} plan`}>
              <div className="adm-panel-head">
                <div>
                  <h2 className="adm-panel-title">{plan.name}</h2>
                  <p className="adm-panel-subtitle">Tier: {plan.tier}</p>
                </div>
                <button
                  type="button"
                  className={`adm-switch${draft.active ? ' adm-badge-ok' : ''}`}
                  onClick={() => updateDraft(plan.key, { active: !draft.active })}
                  aria-pressed={draft.active}
                  aria-label={`${plan.name} active`}
                >
                  <span className={`adm-switch-track${draft.active ? ' adm-switch-track-on' : ''}`}>
                    <span className="adm-switch-knob" />
                  </span>
                  {draft.active ? 'On' : 'Off'}
                </button>
              </div>
              <label className="adm-field">
                <span className="adm-field-label">Name</span>
                <input className="adm-input" value={draft.name} onChange={(e) => updateDraft(plan.key, { name: e.target.value })} aria-label={`${plan.name} name`} />
              </label>
              <label className="adm-field">
                <span className="adm-field-label">Summary</span>
                <textarea className="adm-textarea" value={draft.summary} onChange={(e) => updateDraft(plan.key, { summary: e.target.value })} aria-label={`${plan.name} summary`} />
              </label>
              <div className="adm-rows">
                {draft.entitlements.map((ent) => (
                  <div key={ent.feature} className="adm-row" style={{ alignItems: 'center' }}>
                    <button
                      type="button"
                      className="adm-switch"
                      onClick={() => updateEntitlement(plan.key, ent.feature, { enabled: !ent.enabled })}
                      aria-pressed={ent.enabled}
                      aria-label={`${FEATURE_LABELS[ent.feature] || ent.feature} for ${plan.name}`}
                    >
                      <span className={`adm-switch-track${ent.enabled ? ' adm-switch-track-on' : ''}`}>
                        <span className="adm-switch-knob" />
                      </span>
                      {FEATURE_LABELS[ent.feature] || ent.feature}
                    </button>
                    {ent.feature === 'team' && (
                      <label className="adm-field" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <span className="adm-field-label">Seats</span>
                        <input
                          className="adm-input"
                          type="number"
                          min={0}
                          max={50}
                          style={{ width: 78 }}
                          value={ent.limitValue ?? 0}
                          onChange={(e) => updateEntitlement(plan.key, ent.feature, { limitValue: Number(e.target.value) })}
                          aria-label={`${plan.name} team seat limit`}
                        />
                      </label>
                    )}
                  </div>
                ))}
              </div>
              <div className="adm-btn-row">
                <button type="button" className="adm-btn adm-btn-primary" onClick={() => savePlan(plan.key)} disabled={busy === `plan-${plan.key}`}>
                  {busy === `plan-${plan.key}` ? 'Saving…' : `Save ${plan.name}`}
                </button>
              </div>
            </section>
          );
        })}
      </div>
      {note && <p className="adm-empty-note">{note}</p>}

      <section className="adm-panel" aria-label="Credits">
        <h2 className="adm-panel-title">Credits</h2>
        <p className="adm-panel-subtitle">{creditsNote || 'Adjust a user\u2019s credit balance. A reason is required. Every change is recorded.'}</p>

        <div className="adm-btn-row" style={{ alignItems: 'flex-end' }}>
          <label className="adm-field">
            <span className="adm-field-label">User</span>
            <select className="adm-select" value={creditUser} onChange={(e) => setCreditUser(e.target.value)} aria-label="User for credit change">
              <option value="">Choose a user</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>{u.email || u.id}</option>
              ))}
            </select>
          </label>
          <label className="adm-field">
            <span className="adm-field-label">Change (+ or −)</span>
            <input className="adm-input" type="number" value={delta} onChange={(e) => setDelta(e.target.value)} placeholder="e.g. 10 or -5" aria-label="Credit change" style={{ width: 140 }} />
          </label>
          <label className="adm-field" style={{ flex: '1 1 240px' }}>
            <span className="adm-field-label">Reason</span>
            <input className="adm-input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why this changed" aria-label="Reason for credit change" />
          </label>
          <button type="button" className="adm-btn adm-btn-primary" onClick={adjustCredits} disabled={busy === 'credits'}>
            {busy === 'credits' ? 'Saving…' : 'Adjust balance'}
          </button>
        </div>

        {balances.length === 0 ? (
          <p className="adm-empty-note">No credit balances recorded yet.</p>
        ) : (
          <div className="adm-table-wrap">
            <table className="adm-table" style={{ minWidth: 520 }}>
              <thead>
                <tr><th scope="col">User</th><th scope="col">Balance</th><th scope="col">Updated</th></tr>
              </thead>
              <tbody>
                {balances.map((b) => (
                  <tr key={b.userId}>
                    <td>{b.email || b.userId}</td>
                    <td><span className="adm-balance">{b.balance}</span></td>
                    <td>{new Date(b.updatedAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {ledger.length > 0 && (
          <div>
            <div className="adm-subheading">Recent credit changes</div>
            <ul className="adm-rows">
              {ledger.map((l) => (
                <li key={l.id} className="adm-row">
                  <span className="adm-row-primary">{l.delta > 0 ? `+${l.delta}` : l.delta} · {l.email || l.userId} · {l.reason}</span>
                  <span className="adm-row-meta">{l.actorEmail || 'admin'} · {new Date(l.createdAt).toLocaleString()}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
