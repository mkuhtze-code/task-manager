import { createHash } from 'node:crypto';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { hasOAuthClientIdClaim } from '@/lib/oauthAccessToken';

export type ClaudeScope = 'today:read' | 'tasks:read' | 'tasks:manage' | 'tasks:delete' | 'jobs:read' | 'jobs:manage' | 'meetings:read' | 'meetings:manage' | 'travel:read' | 'travel:manage' | 'inbox:read' | 'inbox:manage';
export type ClaudeAuthResult =
  | { ok: true; userId: string; tokenId: string | null; scopes: ClaudeScope[]; authMethod: 'integration_token' | 'oauth' }
  | { ok: false; error: string; status: number };

const ALL_SCOPES: ClaudeScope[] = ['today:read', 'tasks:read', 'tasks:manage', 'jobs:read', 'jobs:manage', 'meetings:read', 'meetings:manage', 'travel:read', 'travel:manage', 'inbox:read', 'inbox:manage'];
const KNOWN_SCOPES = new Set<string>([...ALL_SCOPES, 'tasks:delete']);

/**
 * Read the scopes granted on a Supabase OAuth access token. Supabase puts the
 * user-approved space-separated scope list in the signed `scope` claim. Only
 * scopes that are in that claim are returned; an absent or unknown claim
 * grants nothing.
 */
export function oauthGrantedScopes(token: string): ClaudeScope[] {
  try {
    const payload = token.split('.')[1];
    if (!payload) return [];
    const claims = JSON.parse(Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')) as { scope?: unknown; scopes?: unknown };
    const granted = typeof claims.scope === 'string'
      ? claims.scope.split(/\s+/)
      : Array.isArray(claims.scopes)
        ? claims.scopes.map(String)
        : [];
    const out: ClaudeScope[] = [];
    for (const scope of granted) {
      if (KNOWN_SCOPES.has(scope) && !out.includes(scope as ClaudeScope)) {
        out.push(scope as ClaudeScope);
      }
    }
    return out;
  } catch {
    return [];
  }
}

export function hashIntegrationToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

async function verifyActiveAccount(userId: string): Promise<string | null> {
  const { data: account, error } = await supabaseAdmin
    .from('account_status').select('status').eq('user_id', userId).maybeSingle();
  if (error) return 'Could not verify account access.';
  if (!account || account.status !== 'active') return 'This account is no longer active.';
  return null;
}

/** Validate a legacy scoped key or a Supabase OAuth access token issued for an MCP client. */
export async function authenticateClaudeRequest(
  request: Request,
  requiredScope: ClaudeScope,
): Promise<ClaudeAuthResult> {
  const authorization = request.headers.get('authorization') ?? '';
  const token = authorization.replace(/^Bearer\s+/i, '').trim();
  if (!token) return { ok: false, error: 'A valid Dokkit credential is required.', status: 401 };

  if (token.startsWith('dkt_live_')) {
    if (!/^dkt_live_[A-Za-z0-9_-]{40,}$/.test(token)) return { ok: false, error: 'A valid Dokkit integration token is required.', status: 401 };
    const { data, error } = await supabaseAdmin.from('integration_tokens')
      .select('id,user_id,scopes,expires_at,revoked_at')
      .eq('token_hash', hashIntegrationToken(token)).maybeSingle();
    if (error) {
      console.error('[claude-auth] credential lookup failed', error.message);
      return { ok: false, error: 'Could not verify integration access.', status: 503 };
    }
    if (!data || data.revoked_at) return { ok: false, error: 'This integration token is invalid or revoked.', status: 401 };
    if (data.expires_at && new Date(data.expires_at).getTime() <= Date.now()) return { ok: false, error: 'This integration token has expired.', status: 401 };
    const scopes = Array.isArray(data.scopes) ? data.scopes as ClaudeScope[] : [];
    if (!scopes.includes(requiredScope)) return { ok: false, error: 'This token is not permitted to ' + requiredScope + '.', status: 403 };
    const accountError = await verifyActiveAccount(data.user_id);
    if (accountError) return { ok: false, error: accountError, status: accountError.includes('no longer active') ? 403 : 503 };
    const { error: touchError } = await supabaseAdmin.from('integration_tokens')
      .update({ last_used_at: new Date().toISOString() }).eq('id', data.id);
    if (touchError) console.warn('[claude-auth] last-used timestamp could not be updated:', touchError.message);
    return { ok: true, userId: data.user_id, tokenId: data.id, scopes, authMethod: 'integration_token' };
  }

  // Supabase Auth validates the JWT's signature, issuer, expiry and session.
  // Requiring the OAuth client_id claim prevents ordinary browser access tokens
  // from being replayed as a third-party MCP connection.
  if (!hasOAuthClientIdClaim(token)) return { ok: false, error: 'A valid Dokkit OAuth access token is required.', status: 401 };
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data.user) return { ok: false, error: 'The Dokkit OAuth access token is invalid or expired.', status: 401 };
  const accountError = await verifyActiveAccount(data.user.id);
  if (accountError) return { ok: false, error: accountError, status: accountError.includes('no longer active') ? 403 : 503 };
  return { ok: true, userId: data.user.id, tokenId: null, scopes: oauthGrantedScopes(token), authMethod: 'oauth' };
}
