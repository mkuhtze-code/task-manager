/**
 * Canonical browser return URLs for the Dokkit app.
 *
 * The marketing site proxies /app to this Next.js application, whose
 * configured basePath is also /app. OAuth must return to that path rather
 * than the marketing site's root.
 */
export function getAppRedirectUrl(origin: string): string {
  return new URL('/app', origin).toString();
}

export function getPasswordRecoveryRedirectUrl(origin: string): string {
  return new URL('/app/reset-password', origin).toString();
}
