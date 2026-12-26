'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import AppHeader from '@/components/AppHeader';
import '../account.css';
import { supabase } from '@/lib/supabaseClient';
import { authedFetch, authedGet } from '@/lib/authedFetch';
import type { ProFeature } from '@/lib/billing/types';
import type { BillingInvoiceRow, BillingSummary } from '@/lib/billing/summaryTypes';
import { PRO_FEATURE_COPY } from '@/lib/billing/types';
import {
  BILLING_CURRENCY,
  PLAN_PRICING,
  formatPlanPrice,
  yearlyDiscountPercent,
  type BillingInterval,
} from '@/lib/billing/pricing';
import {
  buildStorageQuota,
  formatStorageBytes,
  formatStoragePercent,
} from '@/lib/storageQuota';

function formatPeriodEnd(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

function formatInvoiceDate(unix: number): string {
  const date = new Date(unix * 1000);
  if (Number.isNaN(date.getTime())) return 'Date not available';
  return date.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function plainBillingStatus(status: string | null | undefined): string {
  switch ((status ?? '').toLowerCase()) {
    case 'active': return 'Active';
    case 'trialing': return 'Free trial';
    case 'past_due': return 'Payment past due';
    case 'canceled':
    case 'cancelled': return 'Cancelled';
    case 'unpaid': return 'Unpaid';
    case 'incomplete': return 'Payment incomplete';
    case 'incomplete_expired': return 'Payment expired';
    case 'paused': return 'Paused';
    case 'inactive': return 'Inactive';
    case 'none': return 'No paid plan';
    case 'free': return 'Free plan';
    default: return 'Not available';
  }
}

function formatMoney(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: currency.toUpperCase(),
    }).format(amount / 100);
  } catch {
    return `${(amount / 100).toFixed(2)} ${currency}`;
  }
}

function BillingPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const featureParam = searchParams.get('feature') as ProFeature | null;
  const highlightFeature =
    featureParam && featureParam in PRO_FEATURE_COPY
      ? featureParam
      : null;
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<
    'checkout-month' | 'checkout-year' | 'portal' | null
  >(null);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState<BillingSummary | null>(null);
  const [invoices, setInvoices] = useState<BillingInvoiceRow[]>([]);
  const [invoicesError, setInvoicesError] = useState('');

  const load = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    if (!data.session) {
      router.replace('/');
      return;
    }
    setLoading(true);
    setError('');
    const [sumRes, invRes] = await Promise.all([
      authedGet<BillingSummary & { error?: string }>('/api/billing/summary'),
      authedGet<{ invoices?: BillingInvoiceRow[]; error?: string }>(
        '/api/billing/invoices'
      ),
    ]);
    if (!sumRes.ok) {
      console.error('Could not load billing summary', sumRes.data);
      setError('Could not load your plan details. Refresh the page and try again.');
      setSummary(null);
    } else {
      setSummary(sumRes.data as BillingSummary);
    }
    if (invRes.ok) {
      setInvoices(invRes.data.invoices || []);
      setInvoicesError('');
    } else {
      console.error('Could not load invoices', invRes.data);
      setInvoices([]);
      setInvoicesError('Could not load your invoices. Refresh the page and try again.');
    }
    setLoading(false);
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  async function startCheckout(interval: BillingInterval = 'month') {
    setBusy(interval === 'year' ? 'checkout-year' : 'checkout-month');
    setError('');
    try {
      const json = await authedFetch('/api/billing/checkout', { interval });
      if (json.url) {
        window.location.href = json.url as string;
        return;
      }
      // Already subscribed / entitled — open Customer Portal instead
      if (json.code === 'already_subscribed' || json.code === 'already_entitled' || json.usePortal) {
        const portal = await authedFetch('/api/billing/portal', {});
        if (portal.url) {
          window.location.href = portal.url as string;
          return;
        }
      }
      if (json.error) setError(String(json.error));
      else setError('Could not start checkout. Try again in a moment.');
    } catch (e) {
      console.error('Could not start checkout', e);
      setError('Could not start checkout. Check your connection and try again.');
    } finally {
      setBusy(null);
    }
  }

  async function openPortal() {
    setBusy('portal');
    setError('');
    try {
      const json = await authedFetch('/api/billing/portal', {});
      if (json.url) {
        window.location.href = json.url as string;
        return;
      }
      console.error('Could not open billing portal', json);
      setError('Could not open the billing portal. Try again in a moment.');
    } catch (e) {
      console.error('Could not open billing portal', e);
      setError('Could not open the billing portal. Check your connection and try again.');
    } finally {
      setBusy(null);
    }
  }

  if (loading) {
    return (
      <div className="app-shell account-portal">
        <AppHeader title="Billing" upHref="/account" upLabel="Account" />
        <p className="account-muted">Loading billing…</p>
      </div>
    );
  }

  const s = summary;
  const periodLabel = formatPeriodEnd(s?.currentPeriodEnd ?? null);
  const quota = s
    ? buildStorageQuota(s.storageUsedBytes, s.storageLimitBytes)
    : null;
  const showUpgrade =
    s && !s.isPro && !s.isOwner && s.tier !== 'trusted_tester';
  const showPortal =
    s && s.hasStripeCustomer && !s.isOwner && s.tier !== 'trusted_tester';
  const yearlyOff = yearlyDiscountPercent();

  return (
    <div className="app-shell account-portal">
      <AppHeader title="Billing" upHref="/account" upLabel="Account" />

      {error && (
        <p className="account-alert" role="alert">
          {error}
        </p>
      )}

      {/* Why upgrade — when arriving from a Pro surface, trial ended or lapsed */}
      {!s?.isPro && (
        <section className="account-card" aria-labelledby="included-heading">
          <p className="account-card-kicker">Dokkit plan</p>
          <h2 id="included-heading" className="account-card-title">
            {s?.isLapsed
              ? 'Your Dokkit plan has ended'
              : highlightFeature
                ? PRO_FEATURE_COPY[highlightFeature].title
                : 'What Dokkit includes'}
          </h2>
          {s?.isLapsed ? (
            <p className="account-muted">
              Your trial ended or your subscription lapsed. Jobs, Meetings, Travel
              and Calendar are locked until you subscribe again. Subscribe below to
              unlock them.
            </p>
          ) : highlightFeature ? (
            <p className="account-muted">{PRO_FEATURE_COPY[highlightFeature].body}</p>
          ) : (
            <p className="account-muted">
              Expand beyond Today with surfaces that keep work, conversations, and time
              away in one place.
            </p>
          )}

          <div className="billing-keep-note">
            <strong>Your data is never deleted.</strong> Your tasks, jobs, meetings,
            trips and files stay in your account. You can still capture to Today,
            read your existing items, and export your data.
          </div>

          <p className="billing-locked-label">Locked until you subscribe</p>
          <ul className="billing-feature-list">
            {(Object.keys(PRO_FEATURE_COPY) as ProFeature[]).map((key) => (
              <li
                key={key}
                className={
                  highlightFeature === key
                    ? 'billing-feature-item is-highlight'
                    : 'billing-feature-item'
                }
              >
                <span className="billing-feature-name">{PRO_FEATURE_COPY[key].title}</span>
                <span className="billing-feature-desc">{PRO_FEATURE_COPY[key].body}</span>
              </li>
            ))}
          </ul>

          <div className="billing-plans" aria-label="Dokkit plans">
            <div className="billing-plan-card">
              <p className="billing-plan-name">{PLAN_PRICING.month.name}</p>
              <p className="billing-plan-price">
                {PLAN_PRICING.month.display}{' '}
                <span>{BILLING_CURRENCY} / month</span>
              </p>
              <p className="billing-plan-note">
                {PLAN_PRICING.month.trialDays} day free trial. Then{' '}
                {formatPlanPrice('month')}.
              </p>
              <button
                type="button"
                className="btn btn-steel"
                disabled={Boolean(busy) || !s?.stripeConfigured}
                onClick={() => void startCheckout('month')}
              >
                {busy === 'checkout-month'
                  ? 'Opening checkout…'
                  : `Start free trial — ${PLAN_PRICING.month.display}/month`}
              </button>
            </div>
            <div className="billing-plan-card">
              <p className="billing-plan-name">{PLAN_PRICING.year.name}</p>
              <p className="billing-plan-price">
                {PLAN_PRICING.year.display}{' '}
                <span>{BILLING_CURRENCY} / year</span>
              </p>
              <p className="billing-plan-note">
                {PLAN_PRICING.year.note} ({yearlyOff}% off monthly). Bill once a
                year.
              </p>
              <button
                type="button"
                className="btn btn-steel"
                disabled={Boolean(busy) || !s?.stripeConfigured}
                onClick={() => void startCheckout('year')}
              >
                {busy === 'checkout-year'
                  ? 'Opening checkout…'
                  : `Choose yearly — ${PLAN_PRICING.year.display}/year`}
              </button>
            </div>
          </div>

          <p className="account-muted" style={{ marginTop: 12 }}>
            Free keeps Today, tasks, and Reality Check.{' '}
            {s?.stripeConfigured ? (
              'Prices in NZD. Card details are handled by Stripe.'
            ) : (
              'Billing is not configured on this environment yet.'
            )}{' '}
            <a
              href="https://dokkit.space"
              target="_blank"
              rel="noopener noreferrer"
              className="btn-text motion-learn-link"
            >
              Learn more on dokkit.space
              <span className="motion-learn-arrow" aria-hidden="true">→</span>
            </a>
          </p>
        </section>
      )}

      {/* Plan */}
      <section className="account-card" aria-labelledby="plan-heading">
        <p className="account-card-kicker">Current plan</p>
        <h2 id="plan-heading" className="account-card-title">
          {s?.planName ?? 'Plan details not available'}
        </h2>
        <p className="account-muted">{s?.planSummary ?? 'Refresh the page to try again.'}</p>

        <dl className="account-dl">
          <div>
            <dt>Status</dt>
            <dd>
              {s?.isOwner
                ? 'Owner — full access forever'
                : s?.tier === 'trusted_tester'
                  ? 'Trusted tester'
                  : plainBillingStatus(s?.subscriptionStatus || s?.billingStatus)}
              {s?.cancelAtPeriodEnd ? ' · ends after this period' : ''}
              {s?.billingStatus === 'past_due' ? ' · payment needs attention' : ''}
            </dd>
          </div>
          {s?.priceDisplay && (
            <div>
              <dt>Price</dt>
              <dd>
                {s.priceDisplay}
                {s.interval ? ` / ${s.interval}` : ''}
              </dd>
            </div>
          )}
          {periodLabel && s?.isPro && s.tier !== 'trusted_tester' && (
            <div>
              <dt>{s.cancelAtPeriodEnd ? 'Access until' : 'Next renewal'}</dt>
              <dd>{periodLabel}</dd>
            </div>
          )}
        </dl>

        <div className="account-actions">
          {showUpgrade && (
            <button
              type="button"
              className="btn btn-steel"
              disabled={Boolean(busy) || !s?.stripeConfigured}
              onClick={() => void startCheckout('month')}
            >
              {busy === 'checkout-month' ? 'Opening checkout…' : 'Upgrade to Dokkit'}
            </button>
          )}
          {showPortal && (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={Boolean(busy)}
              onClick={() => void openPortal()}
            >
              {busy === 'portal' ? 'Opening billing…' : 'Manage billing'}
            </button>
          )}
          {(s?.tier === 'trusted_tester' || s?.isOwner) && (
            <p className="account-muted">Full access without a card.</p>
          )}
          {showUpgrade && s && !s.stripeConfigured && (
            <p className="account-muted">Billing is not configured on this environment.</p>
          )}
        </div>
      </section>

      {/* Payment method */}
      <section className="account-card" aria-labelledby="pm-heading">
        <h2 id="pm-heading" className="account-card-heading">
          Payment method
        </h2>
        {s?.paymentMethod?.last4 ? (
          <p className="account-body">
            {[s.paymentMethod.brand, '····', s.paymentMethod.last4]
              .filter(Boolean)
              .join(' ')}
            {s.paymentMethod.expMonth && s.paymentMethod.expYear
              ? ` · exp ${s.paymentMethod.expMonth}/${s.paymentMethod.expYear}`
              : ''}
          </p>
        ) : (
          <p className="account-muted">
            {s?.hasStripeCustomer
              ? 'No default card on file. Use Manage billing to add one.'
              : 'No payment method — only needed if you subscribe.'}
          </p>
        )}
        {showPortal && (
          <div className="account-actions">
            <button
              type="button"
              className="btn btn-ghost"
              disabled={Boolean(busy)}
              onClick={() => void openPortal()}
            >
              {busy === 'portal' ? 'Opening billing…' : 'Update payment method'}
            </button>
          </div>
        )}
      </section>

      {/* Storage */}
      {quota && (
        <section className="account-card" aria-labelledby="storage-heading">
          <h2 id="storage-heading" className="account-card-heading">
            Storage
          </h2>
          <p className="account-body">
            {formatStorageBytes(quota.usedBytes)} of{' '}
            {formatStorageBytes(quota.limitBytes)} used (
            {formatStoragePercent(quota.ratio)})
          </p>
          <div
            className="account-meter"
            role="progressbar"
            aria-valuenow={Math.round(quota.ratio * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="account-meter-fill"
              style={{ width: `${Math.min(100, quota.ratio * 100)}%` }}
            />
          </div>
        </section>
      )}

      {/* Invoices */}
      <section className="account-card" aria-labelledby="inv-heading">
        <h2 id="inv-heading" className="account-card-heading">
          Invoices
        </h2>
        {invoicesError && (
          <p className="account-muted" role="status">
            {invoicesError}
          </p>
        )}
        {!invoicesError && invoices.length === 0 && (
          <p className="account-muted">No invoices yet. Invoices appear here after a paid Dokkit subscription.</p>
        )}
        {invoices.length > 0 && (
          <ul className="account-invoice-list">
            {invoices.map((inv) => (
              <li key={inv.id} className="account-invoice-row">
                <div>
                  <span className="account-invoice-date">
                    {formatInvoiceDate(inv.created)}
                  </span>
                  <span className="account-muted">
                    {' '}
                    · {inv.number || inv.status || 'Invoice'}
                  </span>
                </div>
                <div className="account-invoice-right">
                  <span className="account-invoice-amount">
                    {formatMoney(inv.amountPaid, inv.currency)}
                  </span>
                  {(inv.pdfUrl || inv.hostedUrl) && (
                    <a
                      href={inv.pdfUrl || inv.hostedUrl || '#'}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-text account-invoice-link"
                    >
                      View
                    </a>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="account-footnote">
        Card details are handled by Stripe. Dokkit does not store full card numbers.{' '}
        <Link href="/account">Back to Account</Link>
      </p>
    </div>
  );
}


export default function BillingPage() {
  return (
    <Suspense
      fallback={
        <div className="app-shell account-portal">
          <AppHeader title="Billing" upHref="/account" upLabel="Account" />
          <p className="account-muted">Loading billing…</p>
        </div>
      }
    >
      <BillingPageInner />
    </Suspense>
  );
}
