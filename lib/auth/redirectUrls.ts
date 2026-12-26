/**
 * Canonical browser return URLs for the Dokkit app.
 *
 * The marketing site proxies /app to this Next.js application, whose
 * configured basePath is also /app. OAuth must return to that path rather
 * than the marketing site's root.
 */

/** Live app origin. The Android App Links accept this host only. */
export const LIVE_APP_ORIGIN = 'https://www.dokkit.space';

/** App root. Sign-in returns here unless a page asks for another path. */
export const APP_HOME_PATH = '/app';

/** Teams section of the Account page. A team invitee lands here. */
export const APP_ACCOUNT_TEAMS_PATH = '/app/account?section=teams';

function normalizeOrigin(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    // The live site and the Android App Links use www. The apex redirects
    // there, and Android rejects an asset links file behind a redirect.
    if (url.hostname.toLowerCase() === 'dokkit.space') {
      url.hostname = 'www.dokkit.space';
    }
    return url.origin;
  } catch {
    return null;
  }
}

/**
 * Origin to use in auth email links. Prefer the configured public app URL,
 * then the current browser origin, then the live www origin. The configured
 * value may include /app; only its origin is used.
 */
export function getAuthOrigin(fallbackOrigin: string): string {
  const configured =
    process.env.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_SITE_URL;
  const fromEnv = configured ? normalizeOrigin(configured) : null;
  if (fromEnv) return fromEnv;
  return normalizeOrigin(fallbackOrigin) ?? LIVE_APP_ORIGIN;
}

export function getAppRedirectUrl(
  origin: string,
  returnPath: string = APP_HOME_PATH
): string {
  return new URL(returnPath, origin).toString();
}

export function getPasswordRecoveryRedirectUrl(origin: string): string {
  return new URL('/app/reset-password', origin).toString();
}
