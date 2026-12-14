/**
 * Supabase project base URL.
 *
 * Some deployments store the REST endpoint ("https://ref.supabase.co/rest/v1/")
 * in NEXT_PUBLIC_SUPABASE_URL. The SDK builds its own paths (auth, rest,
 * storage), so the base URL must not carry a path segment. Without this, auth
 * calls go to "/rest/v1/auth/v1/..." and return 404.
 */
export function normalizeSupabaseUrl(raw: string): string {
  let url = raw.trim().replace(/\/+$/, '');
  if (url.toLowerCase().endsWith('/rest/v1')) {
    url = url.slice(0, -'/rest/v1'.length).replace(/\/+$/, '');
  }
  return url;
}
