import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const {
  verifyUser,
  checkRateLimit,
  isStripeConfigured,
  getStripe,
  logError,
  from,
  storageList,
  storageRemove,
  deleteUser,
  subscriptionsList,
  subscriptionsCancel,
} = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  checkRateLimit: vi.fn(),
  isStripeConfigured: vi.fn(),
  getStripe: vi.fn(),
  logError: vi.fn(),
  from: vi.fn(),
  storageList: vi.fn(),
  storageRemove: vi.fn(),
  deleteUser: vi.fn(),
  subscriptionsList: vi.fn(),
  subscriptionsCancel: vi.fn(),
}));

vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...args: unknown[]) => verifyUser(...args) }));
vi.mock('@/lib/ratelimit', () => ({ checkRateLimit: (...args: unknown[]) => checkRateLimit(...args) }));
vi.mock('@/lib/billing', () => ({
  isStripeConfigured: (...args: unknown[]) => isStripeConfigured(...args),
  getStripe: (...args: unknown[]) => getStripe(...args),
}));
vi.mock('@/lib/logError', () => ({ logError: (...args: unknown[]) => logError(...args) }));
vi.mock('@/lib/supabaseAdmin', () => ({
  supabaseAdmin: {
    from: (...args: unknown[]) => from(...args),
    storage: {
      from: () => ({
        list: (...args: unknown[]) => storageList(...args),
        remove: (...args: unknown[]) => storageRemove(...args),
      }),
    },
    auth: { admin: { deleteUser: (...args: unknown[]) => deleteUser(...args) } },
  },
}));

import { POST } from '@/app/api/account/delete-account/route';

function request() {
  return new NextRequest('https://dokkit.space/app/api/account/delete-account', {
    method: 'POST',
    headers: { authorization: 'Bearer test' },
  });
}

function query(overrides: Record<string, unknown> = {}) {
  const q: Record<string, unknown> = {};
  Object.assign(q, {
    select: vi.fn(() => q),
    eq: vi.fn(() => q),
    neq: vi.fn(() => q),
    in: vi.fn(() => q),
    limit: vi.fn(() => q),
    update: vi.fn(() => q),
    maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    then: (resolve: (value: unknown) => void) => resolve({ data: [], error: null }),
    ...overrides,
  });
  return q;
}

describe('account deletion billing contract', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    verifyUser.mockResolvedValue({ ok: true, userId: 'user-1', email: 'owner@example.com' });
    checkRateLimit.mockResolvedValue({ allowed: true });
    isStripeConfigured.mockReturnValue(true);
    logError.mockResolvedValue(undefined);
    deleteUser.mockResolvedValue({ error: null });
    storageList.mockResolvedValue({ data: [] });
    subscriptionsList.mockResolvedValue({
      data: [{ id: 'sub_active', status: 'active' }],
    });
    subscriptionsCancel.mockResolvedValue({});
    getStripe.mockReturnValue({
      subscriptions: { list: subscriptionsList, cancel: subscriptionsCancel },
    });
    from.mockImplementation((table: string) => {
      if (table === 'billing_customers') {
        return query({ maybeSingle: vi.fn().mockResolvedValue({ data: { stripe_customer_id: 'cus_1' }, error: null }) });
      }
      if (table === 'billing_subscriptions') return query();
      return query();
    });
  });

  it('cancels active Stripe subscriptions before deleting the account', async () => {
    const order: string[] = [];
    subscriptionsCancel.mockImplementation(async () => { order.push('stripe-cancel'); return {}; });
    deleteUser.mockImplementation(async () => { order.push('delete-user'); return { error: null }; });

    const response = await POST(request());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, subscriptionsCanceled: 1 });
    expect(subscriptionsList).toHaveBeenCalledWith({ customer: 'cus_1', status: 'all', limit: 100 });
    expect(subscriptionsCancel).toHaveBeenCalledWith('sub_active', { invoice_now: false, prorate: true });
    expect(order).toEqual(['stripe-cancel', 'delete-user']);
  });

  it('keeps the account when a live subscription cannot be cancelled', async () => {
    subscriptionsCancel.mockRejectedValue(new Error('Stripe down'));
    from.mockImplementation((table: string) => {
      if (table === 'billing_customers') {
        return query({ maybeSingle: vi.fn().mockResolvedValue({ data: { stripe_customer_id: 'cus_1' }, error: null }) });
      }
      if (table === 'billing_subscriptions') {
        return query({ then: (resolve: (value: unknown) => void) => resolve({ data: [{ id: 'row_1' }], error: null }) });
      }
      return query();
    });

    const response = await POST(request());
    const body = await response.json();

    expect(response.status).toBe(502);
    expect(body.error).toMatch(/Could not cancel your subscription/);
    expect(deleteUser).not.toHaveBeenCalled();
  });

  it('deletes the account when Stripe is not configured', async () => {
    isStripeConfigured.mockReturnValue(false);

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(deleteUser).toHaveBeenCalledWith('user-1');
    expect(subscriptionsCancel).not.toHaveBeenCalled();
  });
});
