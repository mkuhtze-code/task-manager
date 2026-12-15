/** Public URL helpers for app links. Kept free of server-only SDK imports. */

/** The app pages live under this path. It matches basePath in next.config.mjs. */
export const APP_BASE_PATH = '/app';

/**
 * Public URL of the app root, including the base path. Email links and Stripe
 * return URLs use this, so they must point at `/app/...` and not at the
 * marketing site root. The env value can have the path already.
 */
export function appBaseUrl(): string {
  const origin = (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    'http://localhost:3000'
  ).replace(/\/+$/, '');

  return origin.endsWith(APP_BASE_PATH) ? origin : `${origin}${APP_BASE_PATH}`;
}
