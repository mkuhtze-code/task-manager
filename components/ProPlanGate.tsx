'use client';

import Link from 'next/link';
import { PRO_FEATURE_COPY, type ProFeature } from '@/lib/billing/types';
import { BILLING_CURRENCY, PLAN_PRICING } from '@/lib/billing/pricing';

/**
 * Calm upgrade gate — says what is locked, what the person keeps, and the
 * price path. Never blocks capture and never threatens data.
 */
export default function ProPlanGate({
  feature,
  backHref = '/',
  backLabel = 'Back to Today',
  lapsed = false,
}: {
  feature: ProFeature;
  backHref?: string;
  backLabel?: string;
  lapsed?: boolean;
}) {
  const copy = PRO_FEATURE_COPY[feature];
  return (
    <div
      className="meetings-plan-gate pro-plan-gate"
      role="region"
      aria-label={`${copy.title} requires Dokkit`}
    >
      <p className="meetings-plan-gate-kicker">Dokkit plan</p>
      <h2 className="meetings-plan-gate-title">
        {lapsed ? 'Your Dokkit plan has ended' : copy.title}
      </h2>
      <p className="meetings-plan-gate-body">
        {lapsed
          ? `${copy.title} is locked until you subscribe again.`
          : `${copy.title} is part of Dokkit. ${copy.body}`}
      </p>
      <p className="pro-plan-gate-keep">
        Your data is never deleted. You can still capture to Today, read your
        existing items, and export everything.
      </p>
      <ul className="pro-plan-gate-prices">
        <li>
          <strong>
            {PLAN_PRICING.month.display} {BILLING_CURRENCY} / month
          </strong>{' '}
          with a {PLAN_PRICING.month.trialDays} day free trial
        </li>
        <li>
          <strong>
            {PLAN_PRICING.year.display} {BILLING_CURRENCY} / year
          </strong>{' '}
          (save about 30%)
        </li>
      </ul>
      <div className="meetings-plan-gate-actions">
        <Link
          href={`/account/billing?feature=${feature}`}
          className="btn btn-steel"
        >
          See plans and subscribe
        </Link>
        <Link href={backHref} className="btn-text">
          {backLabel}
        </Link>
      </div>
    </div>
  );
}
