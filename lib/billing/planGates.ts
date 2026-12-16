import type { Entitlements } from './types';

/**
 * One switch for every plan gate in the app.
 *
 * Default: OPEN. Free accounts keep their real billing state (`isPro` stays
 * false), but every gated screen, navigation tab, action and API route opens.
 *
 * Set NEXT_PUBLIC_PLAN_GATES_OPEN=false at build and runtime to restore every
 * gate exactly as before. Billing, checkout, webhooks and plan records are
 * untouched by this switch.
 */
export const PLAN_GATES_OPEN_FLAG = 'NEXT_PUBLIC_PLAN_GATES_OPEN';

export function arePlanGatesOpen(): boolean {
  const raw = process.env.NEXT_PUBLIC_PLAN_GATES_OPEN;
  if (raw === undefined || raw.trim() === '') return true;
  const value = raw.trim().toLowerCase();
  return !(value === 'false' || value === '0' || value === 'off' || value === 'no');
}

/** Whether a user may open Pro surfaces and navigation entries. */
export function hasProAccess(entitlements: Pick<Entitlements, 'isPro'>): boolean {
  return entitlements.isPro || arePlanGatesOpen();
}
