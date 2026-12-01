/**
 * Detect the OAuth client_id claim used by Supabase Auth for third-party
 * OAuth access tokens. Callers must still validate the JWT signature with
 * Supabase Auth before trusting any decoded claim.
 */
export function hasOAuthClientIdClaim(token: string): boolean {
  try {
    const payload = token.split('.')[1];
    if (!payload) return false;
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return typeof claims.client_id === 'string' && claims.client_id.length > 0;
  } catch {
    return false;
  }
}
