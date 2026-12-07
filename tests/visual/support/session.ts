import type { Page } from '@playwright/test';
import { THEME_LOCAL_STORAGE_KEY } from './constants';

/**
 * Deterministic authenticated state.
 *
 * AuthProvider calls `supabase.auth.getSession()`, which reads the session out of
 * localStorage — no network round trip while the token is comfortably in date.
 * So we seed that entry directly and the app boots signed in.
 */
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'https://example.supabase.co';

/** supabase-js stores sessions under `sb-<project-ref>-auth-token`. */
export const AUTH_STORAGE_KEY = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;

export const TEST_USER_ID = '00000000-0000-4000-8000-000000000001';

/** Frozen clock: screenshots must not move with the wall clock. */
export const FIXED_TIME = new Date('2026-03-02T09:00:00.000Z');

export function sessionPayload() {
  const expiresAt = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 365;
  return {
    access_token: 'visual-access-token',
    token_type: 'bearer',
    expires_in: 60 * 60 * 24 * 365,
    expires_at: expiresAt,
    refresh_token: 'visual-refresh-token',
    user: {
      id: TEST_USER_ID,
      aud: 'authenticated',
      role: 'authenticated',
      email: 'visual@dokkit.test',
      email_confirmed_at: '2026-01-01T00:00:00.000Z',
      phone: '',
      confirmed_at: '2026-01-01T00:00:00.000Z',
      last_sign_in_at: '2026-03-02T08:00:00.000Z',
      app_metadata: { provider: 'email', providers: ['email'] },
      user_metadata: { full_name: 'Visual Baseline' },
      identities: [],
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-03-02T08:00:00.000Z',
    },
  };
}

/**
 * Seeds session, theme and splash-dismissed flags before any app script runs.
 * Must be called before `page.goto`.
 */
export async function seedAuthenticatedState(page: Page, theme: 'light' | 'dark') {
  const session = sessionPayload();
  const key = AUTH_STORAGE_KEY;
  await page.addInitScript(
    ({ key, session, theme }) => {
      try {
        window.localStorage.setItem(key, JSON.stringify(session));
        window.localStorage.setItem('dokkit-theme', theme);
        // The splash overlay covers the first paint; the app dismisses it via this flag.
        window.localStorage.setItem('dokkit-splash-seen', '1');
        window.sessionStorage.setItem('dokkit-splash-seen', '1');
        window.localStorage.setItem('dokkit-has-signed-in', 'true');
      } catch {
        /* storage can be unavailable; the suite fails loudly on the next assertion */
      }
    },
    { key, session, theme }
  );
}

/** Applies the theme the running project expects, and freezes the clock. */
export async function preparePage(page: Page, theme: 'light' | 'dark') {
  await page.clock.setFixedTime(FIXED_TIME);
  await seedAuthenticatedState(page, theme);
}

export { THEME_LOCAL_STORAGE_KEY };
