'use client';

import InfoTip from '@/components/InfoTip';

import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { useCallback, useEffect, useState } from 'react';
import { useAdminSession } from '../AdminContext';
import { apiUrl } from '@/lib/authedFetch';
import { useErrorShake } from '@/lib/ui/motion';

type Pricing = {
  pricingLive: boolean;
  monthlyPrice: number;
  yearlyPrice: number;
  trialDays: number;
  currency: string;
  updatedAt: string | null;
  updatedByEmail: string | null;
};

type PricingResponse = {
  pricing: Pricing;
  persisted: boolean;
  defaults: { pricingLive: boolean; monthlyPrice: number; yearlyPrice: number; trialDays: number; currency: string };
  note: string;
  stripeWarning: string;
  generatedAt: string;
};

function money(currency: string, value: number): string {
  return `${currency} ${Number(value).toFixed(2)}`;
}

export default function AdminPricingPage() {
  const { session } = useAdminSession();
  const [data, setData] = useState<PricingResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const errorShake = useErrorShake(error);
  const [busy, setBusy] = useState<'toggle' | 'save' | null>(null);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const noticeShake = useErrorShake(notice?.kind === 'error' ? notice.text : '');
  const [monthly, setMonthly] = useState('12');
  const [yearly, setYearly] = useState('99');
  const [trialDays, setTrialDays] = useState('14');

  const applyPricing = useCallback((pricing: Pricing) => {
    setMonthly(String(pricing.monthlyPrice));
    setYearly(String(pricing.yearlyPrice));
    setTrialDays(String(pricing.trialDays));
  }, []);

  const load = useCallback(async () => {
    if (!session?.access_token) return;
    setLoading(true);
    setError('');
    try {
      const res = await fetch(apiUrl('/api/admin/pricing'), {
        headers: { Authorization: `Bearer ${session.access_token}` },
        cache: 'no-store',
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not load pricing settings.');
      const typed = payload as PricingResponse;
      setData(typed);
      applyPricing(typed.pricing);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load pricing settings.');
    } finally {
      setLoading(false);
    }
  }, [session, applyPricing]);

  useEffect(() => {
    load();
  }, [load]);

  async function save(body: Record<string, unknown>, kind: 'toggle' | 'save') {
    if (!session?.access_token) return;
    setBusy(kind);
    setNotice(null);
    try {
      const res = await fetch(apiUrl('/api/admin/pricing'), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify(body),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || 'Could not save pricing settings.');
      const pricing = payload.pricing as Pricing | undefined;
      if (pricing) {
        setData((prev) =>
          prev
            ? { ...prev, pricing, persisted: true, generatedAt: new Date().toISOString() }
            : prev
        );
        applyPricing(pricing);
      }
      const text =
        kind === 'toggle'
          ? body.pricingLive
            ? 'Pricing is now live on the website. The website reads this setting at runtime.'
            : 'Pricing is now hidden on the website. The website reads this setting at runtime.'
          : 'Pricing settings saved. The change is recorded in the audit log.';
      setNotice({ kind: 'success', text: `${text} Remember: Stripe prices are separate and must match.` });
      await load();
    } catch (e) {
      setNotice({ kind: 'error', text: e instanceof Error ? e.message : 'Could not save pricing settings.' });
    } finally {
      setBusy(null);
    }
  }

  const pricing = data?.pricing;
  const live = pricing?.pricingLive === true;

  return (
    <div className="adm-page">
      <div className="adm-page-head">
        <div>
          <div className="adm-page-title">Pricing <InfoTip label="About pricing settings">Website pricing for the public Dokkit site. Only the owner can view or change these settings. Every change is recorded in the audit log.</InfoTip></div>
        </div>
        <div className="adm-page-head-right">
          {pricing && (
            <span className={`adm-badge ${live ? 'adm-badge-ok' : ''}`}>
              {live ? 'Live on the website' : 'Hidden on the website'}
            </span>
          )}
        </div>
      </div>

      {notice && (
        <div
          className={`adm-notice adm-notice-${notice.kind}${notice.kind === 'error' ? ` ${noticeShake}` : ''}`}
          role={notice.kind === 'error' ? 'alert' : 'status'}
        >
          {notice.text}
        </div>
      )}
      {error && <div className={`adm-notice adm-notice-error ${errorShake}`} role="alert">{error}</div>}
      {loading && !data && (
        <div className="adm-panel">
          <InstrumentLoadingState label="Loading pricing" variant="panel" rows={3} />
        </div>
      )}

      {data && pricing && (
        <>
          {!data.persisted && (
            <div className="adm-notice adm-notice-info" role="status">
              Showing built-in defaults. Pricing is treated as hidden. Apply the site_pricing migration to save changes.
            </div>
          )}

          <section className="adm-panel" aria-label="Website pricing visibility">
            <div className="adm-panel-head">
              <div>
                <h2 className="adm-panel-title">Website visibility</h2>
                <p className="adm-panel-subtitle">Shows or hides the pricing page on the public Dokkit website.</p>
              </div>
              <button
                type="button"
                className="adm-switch"
                onClick={() => save({ pricingLive: !live }, 'toggle')}
                disabled={busy !== null}
                aria-pressed={live}
                aria-label={`Website pricing: ${live ? 'Live' : 'Hidden'}`}
              >
                <span className={`adm-switch-track${live ? ' adm-switch-track-on' : ''}`}>
                  <span className="adm-switch-knob" />
                </span>
                {busy === 'toggle' ? 'Saving…' : live ? 'Live' : 'Hidden'}
              </button>
            </div>

            <div className="adm-stat-row">
              <div className="adm-stat">
                <span className="adm-stat-value">{money(pricing.currency, pricing.monthlyPrice)}</span>
                <span className="adm-stat-label">Monthly price</span>
              </div>
              <div className="adm-stat">
                <span className="adm-stat-value">{money(pricing.currency, pricing.yearlyPrice)}</span>
                <span className="adm-stat-label">Yearly price</span>
              </div>
              <div className="adm-stat">
                <span className="adm-stat-value">{pricing.trialDays} days</span>
                <span className="adm-stat-label">Trial length</span>
              </div>
              <div className="adm-stat">
                <span className="adm-stat-value">{pricing.currency}</span>
                <span className="adm-stat-label">Currency</span>
              </div>
            </div>

            <ul className="adm-rows">
              <li className="adm-row">
                <span className="adm-row-primary">Pricing on the website</span>
                <span className={`adm-badge ${live ? 'adm-badge-ok' : ''}`}>{live ? 'Live' : 'Hidden'}</span>
              </li>
              <li className="adm-row">
                <span className="adm-row-primary">Last changed</span>
                <span className="adm-row-meta">
                  {pricing.updatedAt ? new Date(pricing.updatedAt).toLocaleString() : 'Not changed yet'}
                </span>
              </li>
              <li className="adm-row">
                <span className="adm-row-primary">Changed by</span>
                <span className="adm-row-meta">{pricing.updatedByEmail || 'Not recorded yet'}</span>
              </li>
            </ul>

            <p className="adm-empty-note">{data.note}</p>
          </section>

          <section className="adm-panel" aria-label="Displayed prices">
            <h2 className="adm-panel-title">Displayed prices</h2>
            <p className="adm-panel-subtitle">Prices shown on the website pricing page. Currency is set when the pricing row is created.</p>

            <div className="adm-notice adm-notice-info" role="note">
              <strong>Stripe is separate.</strong> {data.stripeWarning}
            </div>

            <div className="adm-btn-row" style={{ alignItems: 'flex-end' }}>
              <label className="adm-field" style={{ flex: '1 1 140px', maxWidth: 200 }}>
                <span className="adm-field-label">Monthly price ({pricing.currency})</span>
                <input
                  className="adm-input"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  value={monthly}
                  onChange={(e) => setMonthly(e.target.value)}
                  aria-label="Monthly price"
                />
              </label>
              <label className="adm-field" style={{ flex: '1 1 140px', maxWidth: 200 }}>
                <span className="adm-field-label">Yearly price ({pricing.currency})</span>
                <input
                  className="adm-input"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  value={yearly}
                  onChange={(e) => setYearly(e.target.value)}
                  aria-label="Yearly price"
                />
              </label>
              <label className="adm-field" style={{ flex: '1 1 120px', maxWidth: 160 }}>
                <span className="adm-field-label">Trial days</span>
                <input
                  className="adm-input"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={365}
                  step="1"
                  value={trialDays}
                  onChange={(e) => setTrialDays(e.target.value)}
                  aria-label="Trial days"
                />
              </label>
              <label className="adm-field" style={{ flex: '0 1 100px' }}>
                <span className="adm-field-label">Currency</span>
                <input className="adm-input" value={pricing.currency} readOnly disabled aria-label="Currency" />
              </label>
              <button
                type="button"
                className="adm-btn adm-btn-primary"
                onClick={() => save({ monthlyPrice: Number(monthly), yearlyPrice: Number(yearly), trialDays: Number(trialDays) }, 'save')}
                disabled={busy !== null}
              >
                {busy === 'save' ? 'Saving…' : 'Save prices'}
              </button>
            </div>

            <p className="adm-empty-note">
              Monthly and yearly prices must be above 0 with up to 2 decimal places. Trial days must be a whole number from 0 to 365.
              The yearly price must be at least the monthly price.
            </p>
          </section>
        </>
      )}
    </div>
  );
}
