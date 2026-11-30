import { createHash } from 'node:crypto';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export type ClaudeScope = 'day:read' | 'proposals:write' | 'proposals:commit';
export type ClaudeAuthResult =
  | { ok: true; userId: string; tokenId: string; scopes: ClaudeScope[] }
  | { ok: false; error: string; status: number };

export function hashIntegrationToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Validate a user-scoped machine credential. Raw credentials are never stored. */
export async function authenticateClaudeRequest(
  request: Request,
  requiredScope: ClaudeScope,
): Promise<ClaudeAuthResult> {
  const authorization = request.headers.get('authorization') ?? '';
  const token = authorization.replace(/^Bearer\\s+/i, '').trim();
  if (!/^dkt_live_[A-Za-z0-9_-]{40,}$/.test(token)) {
    return { ok: false, error: 'A valid Dokkit integration token is required.', status: 401 };
  }

  const { data, error } = await supabaseAdmin
    .from('integration_tokens')
    .select('id,user_id,scopes,expires_at,revoked_at')
    .eq('token_hash', hashIntegrationToken(token))
    .maybeSingle();

  if (error) {
    console.error('[claude-auth] credential lookup failed', error.message);
    return { ok: false, error: 'Could not verify integration access.', status: 503 };
  }
  if (!data || data.revoked_at) {
    return { ok: false, error: 'This integration token is invalid or revoked.', status: 401 };
  }
  if (data.expires_at && new Date(data.expires_at).getTime() <= Date.now()) {
    return { ok: false, error: 'This integration token has expired.', status: 401 };
  }

  const scopes = Array.isArray(data.scopes) ? data.scopes as ClaudeScope[] : [];
  if (!scopes.includes(requiredScope)) {
    return { ok: false, error: 'This token is not permitted to ' + requiredScope + '.', status: 403 };
  }

  const { error: touchError } = await supabaseAdmin
    .from('integration_tokens')
    .update({ last_used_at: new Date().toISOString() })
    .eq('id', data.id);
  if (touchError) console.warn('[claude-auth] last-used timestamp could not be updated:', touchError.message);

  return { ok: true, userId: data.user_id, tokenId: data.id, scopes };
}
