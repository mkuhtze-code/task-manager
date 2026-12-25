// @vitest-environment happy-dom
import { createClient } from '@supabase/supabase-js';
import { beforeEach, describe, expect, it } from 'vitest';

/**
 * Proves the session JSON that the Android shell seeds into WebView
 * localStorage (`SupabaseSessionSeedBuilder` / `AuthBootstrapPage`) is read by
 * the real supabase-js client on the next app boot, with no network call.
 */
function segment(value: unknown): string {
  return Buffer.from(JSON.stringify(value))
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function seededSession() {
  const token = `${segment({ alg: 'HS256', typ: 'JWT' })}.${segment({
    aud: 'authenticated',
    exp: 4102444800,
    iat: 4070908800,
    iss: 'https://testref.supabase.co/auth/v1',
    sub: '11111111-2222-4333-8444-555555555555',
    email: 'owner@dokkit.space',
    role: 'authenticated',
    app_metadata: { provider: 'google', providers: ['google'] },
    user_metadata: { full_name: 'Owner' },
    is_anonymous: false,
  })}.sig`;
  return {
    access_token: token,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: 4102444800,
    refresh_token: 'refresh-1',
    user: {
      id: '11111111-2222-4333-8444-555555555555',
      aud: 'authenticated',
      role: 'authenticated',
      email: 'owner@dokkit.space',
      email_confirmed_at: '2026-01-01T00:00:00Z',
      phone: '',
      confirmed_at: '2026-01-01T00:00:00Z',
      last_sign_in_at: '2026-01-01T00:00:00Z',
      app_metadata: { provider: 'google', providers: ['google'] },
      user_metadata: { full_name: 'Owner' },
      identities: [],
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
      is_anonymous: false,
    },
  };
}

describe('Android seeded Supabase session', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('boots signed in when supabase-js reads sb-<ref>-auth-token from localStorage', async () => {
    const session = seededSession();
    window.localStorage.setItem('sb-testref-auth-token', JSON.stringify(session));
    const supabase = createClient('https://testref.supabase.co', 'public-anon-key', {
      auth: {
        flowType: 'implicit',
        persistSession: true,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      realtime: { transport: class {} as never },
    });

    const { data, error } = await supabase.auth.getSession();

    expect(error).toBeNull();
    expect(data.session?.access_token).toBe(session.access_token);
    expect(data.session?.refresh_token).toBe('refresh-1');
    expect(data.session?.user?.id).toBe('11111111-2222-4333-8444-555555555555');
    expect(data.session?.user?.email).toBe('owner@dokkit.space');
  });
});
