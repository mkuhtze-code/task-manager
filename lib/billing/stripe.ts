import Stripe from 'stripe';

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

/** The app pages live under this path. It matches basePath in next.config.mjs. */
export const APP_BASE_PATH = '/app';

/**
 * Public URL of the app root, including the base path. Email links and Stripe
 * return URLs use this, so they must point at `/app/...` and not at the
 * marketing site root. The env value can have the path already.
 */
export function appBaseUrl(): string {
  const origin = (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    'http://localhost:3000'
  ).replace(/\/+$/, '');

  return origin.endsWith(APP_BASE_PATH) ? origin : `${origin}${APP_BASE_PATH}`;
}

export function isStripeConfigured(): boolean {
  return Boolean(
    process.env.STRIPE_SECRET_KEY &&
      process.env.STRIPE_PRICE_MONTHLY &&
      process.env.STRIPE_WEBHOOK_SECRET
  );
}
