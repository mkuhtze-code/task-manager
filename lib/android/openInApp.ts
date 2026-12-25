/**
 * Helpers for returning from an Android browser sign-in to the Dokkit APK.
 *
 * The Android shell registers https://www.dokkit.space/app and /app/api/auth/... 
 * as verified App Links, with a dover:// custom scheme as fallback. When Chrome
 * still has the page because App Links are not verified yet, the banner uses an
 * explicit com.dokkit.app intent so the installed app can take over. The
 * native shell injects the session tokens into the WebView Supabase client, so
 * the session is stored in the WebView and survives an app restart.
 */

export const ANDROID_AUTH_RETURN_KEY = 'dokkit-open-in-dokkit';
export const NATIVE_SESSION_STORAGE_KEY = 'dokkit-native-session';
export const DOKKIT_APP_PACKAGE = 'com.dokkit.app';
export const DOKKIT_APP_URL = 'https://www.dokkit.space/app';

type AuthSessionLike =
  | {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      expires_at?: number;
      token_type?: string;
    }
  | null
  | undefined;

export function isAndroidBrowser(userAgent: string, hasNativeBridge: boolean): boolean {
  return !hasNativeBridge && /Android/i.test(userAgent);
}

export function hasAuthReturnParams(href: string): boolean {
  try {
    const url = new URL(href);
    const markers = /(?:^|[?&#])(?:access_token|refresh_token|code|error|error_description|type)=/.test(
      `${url.search}${url.hash}`
    );
    return markers || url.pathname.includes('/api/auth/');
  } catch {
    return false;
  }
}

function sessionParams(session: AuthSessionLike): URLSearchParams | null {
  if (!session || !session.access_token || !session.refresh_token) return null;
  const expiresIn =
    typeof session.expires_in === 'number'
      ? session.expires_in
      : typeof session.expires_at === 'number'
        ? Math.max(1, Math.round(session.expires_at - Date.now() / 1000))
        : 3600;
  return new URLSearchParams({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_in: String(expiresIn),
    token_type: session.token_type || 'bearer',
    type: 'magiclink',
  });
}

/** Build a callback URL that carries the browser session into the WebView. */
export function sessionHandoffUrl(appUrl: string, session: AuthSessionLike): string | null {
  const params = sessionParams(session);
  if (!params) return null;
  const base = appUrl.split('#')[0];
  return `${base}#${params.toString()}`;
}

/**
 * Explicit intent to the Dokkit app. Uses the dover:// fallback to pass the
 * full return URL (including its hash fragment) and falls back to the app URL
 * when the app is not installed.
 */
export function buildOpenInDokkitHref(
  targetUrl: string,
  fallbackUrl: string = DOKKIT_APP_URL
): string {
  const target = encodeURIComponent(targetUrl);
  const fallback = encodeURIComponent(fallbackUrl);
  return (
    `intent://open?url=${target}#Intent;scheme=dover;` +
    `package=${DOKKIT_APP_PACKAGE};S.browser_fallback_url=${fallback};end`
  );
}

/** Custom-scheme URL that hands Supabase tokens straight to the native shell. */
export function sessionHandoffDeepLink(session: AuthSessionLike): string | null {
  const params = sessionParams(session);
  if (!params) return null;
  return `dover://session?${params.toString()}`;
}

/**
 * Explicit intent that delivers the signed-in browser session to the app.
 * The app injects the tokens into its WebView Supabase client. Returns null
 * when there is no usable session, so the caller can fall back to opening the
 * app URL.
 */
export function buildSessionHandoffHref(
  session: AuthSessionLike,
  fallbackUrl: string = DOKKIT_APP_URL
): string | null {
  const deepLink = sessionHandoffDeepLink(session);
  if (!deepLink) return null;
  const query = deepLink.slice('dover://session?'.length);
  const fallback = encodeURIComponent(fallbackUrl);
  return (
    `intent://session?${query}#Intent;scheme=dover;` +
    `package=${DOKKIT_APP_PACKAGE};S.browser_fallback_url=${fallback};end`
  );
}

/**
 * Runs in <head> before React mounts. Native code can call
 * window.DokkitAuth.applySession(payload) at any time after page finish.
 * The payload is queued in sessionStorage until the bridge consumes it.
 */
export const ANDROID_NATIVE_AUTH_SCRIPT = `
(function () {
  try {
    if (window.DokkitAuth) return;
    var KEY = ${JSON.stringify(NATIVE_SESSION_STORAGE_KEY)};
    window.DokkitAuth = {
      pending: null,
      applySession: function (payload) {
        if (!payload) return;
        try { window.sessionStorage.setItem(KEY, JSON.stringify(payload)); } catch (e) {}
        window.DokkitAuth.pending = payload;
        try { window.dispatchEvent(new Event('dokkit-native-session')); } catch (e) {}
      },
      takePending: function () {
        var payload = window.DokkitAuth.pending;
        window.DokkitAuth.pending = null;
        if (!payload) {
          try {
            var raw = window.sessionStorage.getItem(KEY);
            if (raw) payload = JSON.parse(raw);
          } catch (e) {}
        }
        try { window.sessionStorage.removeItem(KEY); } catch (e) {}
        return payload || null;
      }
    };
  } catch (e) {}
})();
`.trim();

/** Runs in <head> before Supabase can consume or strip the auth return URL. */
export const ANDROID_AUTH_RETURN_SCRIPT = `
(function () {
  try {
    if (!/Android/i.test(navigator.userAgent)) return;
    if (typeof window.DokkitShareFilesNative !== 'undefined') return;
    var href = window.location.href || '';
    var search = window.location.search || '';
    var hash = window.location.hash || '';
    var markers = /(?:^|[?&#])(?:access_token|refresh_token|code|error|error_description|type)=/.test(search + hash);
    if (markers || window.location.pathname.indexOf('/api/auth/') !== -1) {
      window.sessionStorage.setItem(${JSON.stringify(ANDROID_AUTH_RETURN_KEY)}, href);
    }
  } catch (e) {}
})();
`.trim();
