import Stripe from 'stripe';
import type { BillingInterval } from './pricing';

let stripe: Stripe | null = null;

export function getStripe(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    throw new Error('STRIPE_SECRET_KEY is not configured');
  }
  if (!stripe) {
    stripe = new Stripe(key, {
      apiVersion: '2025-02-24.acacia',
      typescript: true,
    });
  }
  return stripe;
}

export function getStripePriceMonthly(): string {
  const id = process.env.STRIPE_PRICE_MONTHLY;
  if (!id) throw new Error('STRIPE_PRICE_MONTHLY is not configured');
  return id;
}

export function getStripePriceYearly(): string {
  const id = process.env.STRIPE_PRICE_YEARLY;
  if (!id) throw new Error('STRIPE_PRICE_YEARLY is not configured');
  return id;
}

export function getStripePriceForInterval(interval: BillingInterval): string {
  return interval === 'year' ? getStripePriceYearly() : getStripePriceMonthly();
}

export function isStripeConfigured(): boolean {
  return Boolean(
    process.env.STRIPE_SECRET_KEY &&
      process.env.STRIPE_PRICE_MONTHLY &&
      process.env.STRIPE_WEBHOOK_SECRET
  );
}

/** Both paid prices are present, so the plan picker can offer monthly and yearly. */
export function areBothPricesConfigured(): boolean {
  return Boolean(
    process.env.STRIPE_PRICE_MONTHLY && process.env.STRIPE_PRICE_YEARLY
  );
}
