/**
 * Applies a Supabase session that the Android shell passed into the WebView.
 *
 * `supabase.auth.setSession` stores the session in localStorage, which the
 * WebView keeps on disk, so the person stays signed in after the app restarts.
 */

export type NativeAuthPayload = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number | string;
  token_type?: string;
  code?: string;
};

type AuthResult = { error?: { message?: string } | null };

export type SupabaseAuthLike = {
  setSession: (credentials: {
    access_token: string;
    refresh_token: string;
  }) => Promise<AuthResult>;
  exchangeCodeForSession: (code: string) => Promise<AuthResult>;
};

type DokkitAuthGlobal = {
  pending?: NativeAuthPayload | null;
  takePending?: () => NativeAuthPayload | null;
};

export function readNativeAuthPayload(): NativeAuthPayload | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { DokkitAuth?: DokkitAuthGlobal }).DokkitAuth;
  if (!bridge || typeof bridge.takePending !== 'function') return null;
  try {
    const payload = bridge.takePending();
    return payload && typeof payload === 'object' ? payload : null;
  } catch {
    return null;
  }
}

export function normalizeNativeAuthPayload(payload: NativeAuthPayload | null): NativeAuthPayload | null {
  if (!payload || typeof payload !== 'object') return null;
  const accessToken = typeof payload.access_token === 'string' ? payload.access_token.trim() : '';
  const refreshToken = typeof payload.refresh_token === 'string' ? payload.refresh_token.trim() : '';
  const code = typeof payload.code === 'string' ? payload.code.trim() : '';
  if (accessToken && refreshToken) {
    return { ...payload, access_token: accessToken, refresh_token: refreshToken };
  }
  if (code) return { ...payload, code };
  return null;
}

export async function applyNativeAuthPayload(
  payload: NativeAuthPayload | null,
  auth: SupabaseAuthLike
): Promise<{ ok: boolean; error?: string }> {
  const normalized = normalizeNativeAuthPayload(payload);
  if (!normalized) return { ok: false, error: 'No session data.' };
  if (normalized.access_token && normalized.refresh_token) {
    const { error } = await auth.setSession({
      access_token: normalized.access_token,
      refresh_token: normalized.refresh_token,
    });
    return error ? { ok: false, error: error.message || 'Could not store the session.' } : { ok: true };
  }
  if (normalized.code) {
    const { error } = await auth.exchangeCodeForSession(normalized.code);
    return error ? { ok: false, error: error.message || 'Could not exchange the sign-in code.' } : { ok: true };
  }
  return { ok: false, error: 'No session data.' };
}
