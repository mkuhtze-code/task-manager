import { describe, expect, it, vi } from 'vitest';
import {
  applyNativeAuthPayload,
  normalizeNativeAuthPayload,
} from '@/lib/android/nativeSession';

describe('native session handoff', () => {
  it('stores the session in the Supabase client so the WebView keeps it', async () => {
    const auth = {
      setSession: vi.fn().mockResolvedValue({ data: { session: { access_token: 'a' } }, error: null }),
      exchangeCodeForSession: vi.fn().mockResolvedValue({ data: {}, error: null }),
    };
    const result = await applyNativeAuthPayload(
      { access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 3600 },
      auth
    );
    expect(result).toEqual({ ok: true });
    expect(auth.setSession).toHaveBeenCalledWith({
      access_token: 'access-1',
      refresh_token: 'refresh-1',
    });
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
  });

  it('exchanges a PKCE code when the handoff carries no tokens', async () => {
    const auth = {
      setSession: vi.fn().mockResolvedValue({ data: {}, error: null }),
      exchangeCodeForSession: vi.fn().mockResolvedValue({ data: {}, error: null }),
    };
    const result = await applyNativeAuthPayload({ code: 'one-time' }, auth);
    expect(result).toEqual({ ok: true });
    expect(auth.exchangeCodeForSession).toHaveBeenCalledWith('one-time');
    expect(auth.setSession).not.toHaveBeenCalled();
  });

  it('rejects incomplete payloads and reports Supabase errors', async () => {
    expect(normalizeNativeAuthPayload({ access_token: 'only' })).toBeNull();
    expect(normalizeNativeAuthPayload(null)).toBeNull();
    const auth = {
      setSession: vi.fn().mockResolvedValue({ data: {}, error: { message: 'expired' } }),
      exchangeCodeForSession: vi.fn().mockResolvedValue({ data: {}, error: null }),
    };
    expect(await applyNativeAuthPayload(null, auth)).toEqual({
      ok: false,
      error: 'No session data.',
    });
    expect(
      await applyNativeAuthPayload({ access_token: 'a', refresh_token: 'r' }, auth)
    ).toEqual({ ok: false, error: 'expired' });
  });
});
