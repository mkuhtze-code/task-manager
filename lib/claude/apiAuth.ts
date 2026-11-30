import { createHash } from 'node:crypto';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { checkRateLimit } from '@/lib/ratelimit';

export type ClaudeApiAuth =
  | { ok: true; userId: string; keyId: string; scopes: string[] }
  | { ok: false; error: string; status: number };

export async function verifyClaudeApiKey(req: Request, requiredScope?: string): Promise<ClaudeApiAuth> {
  const header = req.headers.get('authorization') ?? '';
  const match = /^Bearer\s+(dkc_[A-Za-z0-9_-]{40,})$/.exec(header);
  if (!match) return { ok: false, error: 'Missing or invalid Dokkit machine credential', status: 401 };

  const keyHash = createHash('sha256').update(match[1]).digest('hex');
  const { data: key, error } = await supabaseAdmin
    .from('claude_api_keys')
    .select('id, user_id, scopes')
    .eq('key_hash', keyHash)
    .is('revoked_at', null)
    .maybeSingle();
  if (error) return { ok: false, error: 'Could not verify machine credential', status: 503 };
  if (!key) return { ok: false, error: 'Invalid or revoked machine credential', status: 401 };

  const { data: account, error: accountError } = await supabaseAdmin
    .from('account_status')
    .select('status')
    .eq('user_id', key.user_id)
    .maybeSingle();
  if (accountError) return { ok: false, error: 'Could not verify account access', status: 503 };
  if (!account || account.status !== 'active') return { ok: false, error: 'This account is no longer active', status: 403 };

  const scopes = Array.isArray(key.scopes) ? key.scopes.filter((scope: unknown): scope is string => typeof scope === 'string') : [];
  if (requiredScope && !scopes.includes(requiredScope)) {
    return { ok: false, error: 'This credential is not permitted to use ' + requiredScope, status: 403 };
  }

  const limit = await checkRateLimit('claude-api:' + key.id);
  if (!limit.allowed) return { ok: false, error: 'Rate limit exceeded', status: 429 };

  await supabaseAdmin.from('claude_api_keys').update({ last_used_at: new Date().toISOString() }).eq('id', key.id);
  return { ok: true, userId: key.user_id, keyId: key.id, scopes };
}

export async function auditClaudeApi(
  userId: string,
  keyId: string,
  action: string,
  details: Record<string, unknown> = {},
): Promise<void> {
  const { error } = await supabaseAdmin.from('claude_api_audit').insert({
    user_id: userId,
    api_key_id: keyId,
    action,
    details,
  });
  if (error) console.warn('[claude-api] audit write failed', error.message);
}
