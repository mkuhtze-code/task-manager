/**
 * Dokkit paid pricing.
 *
 * Currency: NZD. The app and Stripe code already default to "nzd"
 * (see app/api/billing/summary/route.ts and invoices route).
 *
 * Monthly: $12 NZD a month, with a 14 day free trial.
 * Yearly:  $99 NZD a year (about 30% off 12 × $12 = $144).
 */
export type BillingInterval = 'month' | 'year';

export type PlanPrice = {
  interval: BillingInterval;
  name: string;
  amountCents: number;
  display: string;
  cadence: string;
  trialDays: number;
  envKey: 'STRIPE_PRICE_MONTHLY' | 'STRIPE_PRICE_YEARLY';
  note: string;
};

export const BILLING_CURRENCY = 'NZD';
export const MONTHLY_TRIAL_DAYS = 14;

export const PLAN_PRICING: Record<BillingInterval, PlanPrice> = {
  month: {
    interval: 'month',
    name: 'Monthly',
    amountCents: 1200,
    display: '$12',
    cadence: 'month',
    trialDays: MONTHLY_TRIAL_DAYS,
    envKey: 'STRIPE_PRICE_MONTHLY',
    note: '14 day free trial',
  },
  year: {
    interval: 'year',
    name: 'Yearly',
    amountCents: 9900,
    display: '$99',
    cadence: 'year',
    trialDays: 0,
    envKey: 'STRIPE_PRICE_YEARLY',
    note: 'Save about 30%',
  },
};

/** Yearly saving against twelve monthly payments, as a whole percent. */
export function yearlyDiscountPercent(): number {
  const fullYear = PLAN_PRICING.month.amountCents * 12;
  return Math.round((1 - PLAN_PRICING.year.amountCents / fullYear) * 100);
}

export function normalizeBillingInterval(raw: unknown): BillingInterval {
  return raw === 'year' ? 'year' : 'month';
}

export function trialDaysForInterval(interval: BillingInterval): number {
  return PLAN_PRICING[interval].trialDays;
}

export function formatPlanPrice(interval: BillingInterval): string {
  const plan = PLAN_PRICING[interval];
  return `${plan.display} ${BILLING_CURRENCY} / ${plan.cadence}`;
}
