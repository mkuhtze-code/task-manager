/**
 * Helpers for returning from an Android browser sign-in to the Dokkit APK.
 *
 * The Android shell registers https://www.dokkit.space/app and /app/api/auth/...
 * as verified App Links, with a dover:// custom scheme as fallback. When Chrome
 * still has the page because App Links are not verified yet, the banner uses an
 * explicit com.dokkit.app intent so the installed app can take over.
 */

export const ANDROID_AUTH_RETURN_KEY = 'dokkit-open-in-dokkit';
export const DOKKIT_APP_PACKAGE = 'com.dokkit.app';
export const DOKKIT_APP_URL = 'https://www.dokkit.space/app';

type AuthSessionLike =
  | {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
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

/** Build a callback URL that carries the browser session into the WebView. */
export function sessionHandoffUrl(appUrl: string, session: AuthSessionLike): string | null {
  if (!session?.access_token || !session?.refresh_token) return null;
  const params = new URLSearchParams({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_in: String(session.expires_in ?? 3600),
    token_type: session.token_type || 'bearer',
    type: 'magiclink',
  });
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
