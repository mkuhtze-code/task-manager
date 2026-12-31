'use client';

import { useAdminSession } from '../AdminContext';
import { useAdminFetch } from '@/lib/admin/useAdminFetch';
import type { BusinessMetrics } from '@/lib/admin/businessMetrics';
import AdminPanel from '@/components/admin/AdminPanel';
import StatusIndicator from '@/components/admin/StatusIndicator';
import InfoTip from '@/components/InfoTip';

export default function AdminStripePage() {
  const { session } = useAdminSession();
  const { data, loading, error } = useAdminFetch<BusinessMetrics>(
    '/api/admin/business',
    session?.access_token
  );

  if (loading) return null;

  const stripe = data?.stripe;

  return (
    <div style={{ marginTop: 'var(--space-4)' }}>
      <p style={{ fontSize: 13, color: 'var(--ink-muted)', marginBottom: 16, maxWidth: 520 }}>
        Payment posture <InfoTip label="About payment data">Secrets remain in environment variables. Admin never displays API keys, webhook secrets, or card data.</InfoTip>
      </p>
      {error && (
        <p style={{ color: 'var(--danger)', fontSize: 13 }} role="alert">
          {error}
        </p>
      )}
      {stripe && (
        <AdminPanel title="Stripe connection" subtitle="Configuration only">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
            <StatusIndicator state={stripe.state} compact />
            <strong style={{ fontSize: 13 }}>
              {stripe.configured ? 'Configured' : 'Not configured'}
            </strong>
            {stripe.configured && (
              <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                {stripe.mode} mode
              </span>
            )}
          </div>
          <p style={{ fontSize: 13, color: 'var(--ink-muted)', margin: 0 }}>{stripe.detail}</p>
          <InfoTip label="About Stripe billing actions">
            Checkout and Customer Portal run in the app via server routes. Webhooks update account_tier and billing_subscriptions. Use the Stripe Dashboard for actions on a single customer.
          </InfoTip>
        </AdminPanel>
      )}
      {data && data.billingEvents7d > 0 && (
        <p style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 16 }}>
          {data.billingEvents7d} billing event(s) recorded in the last 7 days (webhook intake).
        </p>
      )}
    </div>
  );
}
