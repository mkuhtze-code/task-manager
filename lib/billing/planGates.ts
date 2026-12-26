import type { Entitlements } from './types';

/**
 * One switch for every plan gate in the app.
 *
 * Default: CLOSED (billing gate ON). Paid surfaces need a Dokkit plan (or the
 * owner bypass). An active trial, an active subscription, a trusted tester or
 * the owner keeps full access.
 *
 * Set NEXT_PUBLIC_PLAN_GATES_OPEN=true at build and runtime to temporarily
 * open every gate without changing billing state. Billing, checkout, webhooks
 * and plan records are untouched by this switch.
 */
export const PLAN_GATES_OPEN_FLAG = 'NEXT_PUBLIC_PLAN_GATES_OPEN';

export function arePlanGatesOpen(): boolean {
  const raw = process.env.NEXT_PUBLIC_PLAN_GATES_OPEN;
  if (raw === undefined || raw.trim() === '') return false;
  const value = raw.trim().toLowerCase();
  return value === 'true' || value === '1' || value === 'on' || value === 'yes';
}

/** Whether a user may open Pro surfaces and navigation entries. */
export function hasProAccess(entitlements: Pick<Entitlements, 'isPro'>): boolean {
  return entitlements.isPro || arePlanGatesOpen();
}
