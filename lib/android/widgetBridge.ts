/**
 * Web side of the Android home-screen widgets.
 *
 * The Dokkit web app is the only place the Supabase session is created. The
 * Android shell exposes a tiny `window.DokkitWidgetsNative` bridge; this code
 * shares the current session with it so the widgets can read Today and save
 * captures straight to the same Dokkit account. Nothing is rendered by the
 * widgets from this session; tokens stay in app-private storage on the phone.
 */

export const WIDGET_BRIDGE_KEY = 'DokkitWidgetsNative';
export const WIDGET_REFRESH_MS = 45_000;

export type WidgetNativeBridge = {
  publishSession: (json: string) => void;
  /** Removed in app 0.4.1: native no longer exposes stored tokens to pages. */
  currentSession?: () => string;
  refresh: () => void;
  clearSession: () => void;
};

export type WidgetSessionPayload = {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  user_id: string;
};

type WebSessionLike =
  | {
      access_token?: string;
      refresh_token?: string;
      expires_at?: number;
      expires_in?: number;
      user?: { id?: string } | null;
    }
  | null
  | undefined;

export function getWidgetBridge(): WidgetNativeBridge | null {
  if (typeof window === 'undefined') return null;
  const host = window as unknown as Record<string, unknown>;
  const candidate = host[WIDGET_BRIDGE_KEY] as Partial<WidgetNativeBridge> | undefined;
  if (!candidate || typeof candidate.publishSession !== 'function') return null;
  return candidate as WidgetNativeBridge;
}

/** Session shape the native side stores (same fields as its own refresh). */
export function buildWidgetSessionPayload(
  session: WebSessionLike,
  nowSeconds: number = Math.floor(Date.now() / 1000)
): WidgetSessionPayload | null {
  const access = typeof session?.access_token === 'string' ? session.access_token.trim() : '';
  const refresh = typeof session?.refresh_token === 'string' ? session.refresh_token.trim() : '';
  const userId = typeof session?.user?.id === 'string' ? session.user.id.trim() : '';
  if (!access || !refresh || !userId) return null;
  const expiresAt =
    typeof session?.expires_at === 'number' && session.expires_at > 0
      ? session.expires_at
      : nowSeconds + (typeof session?.expires_in === 'number' ? session.expires_in : 3600);
  return { access_token: access, refresh_token: refresh, expires_at: expiresAt, user_id: userId };
}

export function parseNativeWidgetSession(raw: string | null | undefined): WidgetSessionPayload | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<WidgetSessionPayload> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    const access = typeof parsed.access_token === 'string' ? parsed.access_token.trim() : '';
    const refresh = typeof parsed.refresh_token === 'string' ? parsed.refresh_token.trim() : '';
    const userId = typeof parsed.user_id === 'string' ? parsed.user_id.trim() : '';
    const expiresAt = typeof parsed.expires_at === 'number' ? parsed.expires_at : 0;
    if (!access || !refresh || !userId || expiresAt <= 0) return null;
    return { access_token: access, refresh_token: refresh, expires_at: expiresAt, user_id: userId };
  } catch {
    return null;
  }
}

/**
 * When the native sync refreshed the token while the WebView was closed, the
 * WebView adopts it instead of trying the rotated (now invalid) refresh token.
 */
export function shouldAdoptNativeSession(
  web: WidgetSessionPayload | null,
  native: WidgetSessionPayload | null
): boolean {
  if (!web || !native) return false;
  if (web.user_id !== native.user_id) return false;
  if (web.access_token === native.access_token) return false;
  return native.expires_at > web.expires_at + 30;
}

export function readNativeWidgetSession(bridge: WidgetNativeBridge | null): WidgetSessionPayload | null {
  if (!bridge || typeof bridge.currentSession !== 'function') return null;
  try {
    return parseNativeWidgetSession(bridge.currentSession());
  } catch {
    return null;
  }
}
