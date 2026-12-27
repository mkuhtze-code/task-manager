import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/supabaseAdmin', () => ({ supabaseAdmin: {} }));

import { oauthGrantedScopes } from '../claudeAuth';

function unsignedJwt(payload: Record<string, unknown>) {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return encode({ alg: 'none', typ: 'JWT' }) + '.' + encode(payload) + '.signature';
}

describe('OAuth granted scopes', () => {
  it('returns only the scopes present in the signed scope claim', () => {
    const token = unsignedJwt({ sub: 'user-1', client_id: 'claude', scope: 'today:read tasks:manage' });
    expect(oauthGrantedScopes(token)).toEqual(['today:read', 'tasks:manage']);
  });

  it('does not grant any write scope when only read scopes were approved', () => {
    const token = unsignedJwt({ sub: 'user-1', client_id: 'claude', scope: 'today:read tasks:read' });
    expect(oauthGrantedScopes(token)).toEqual(['today:read', 'tasks:read']);
    expect(oauthGrantedScopes(token)).not.toContain('tasks:manage');
    expect(oauthGrantedScopes(token)).not.toContain('tasks:delete');
  });

  it('returns nothing when the scope claim is absent or unknown', () => {
    expect(oauthGrantedScopes(unsignedJwt({ sub: 'user-1', client_id: 'claude' }))).toEqual([]);
    expect(oauthGrantedScopes(unsignedJwt({ sub: 'user-1', scope: 'admin:all' }))).toEqual([]);
    expect(oauthGrantedScopes('not-a-jwt')).toEqual([]);
  });

  it('deduplicates repeated scopes and accepts an array claim', () => {
    const token = unsignedJwt({ scopes: ['travel:read', 'travel:read', 'unknown'] });
    expect(oauthGrantedScopes(token)).toEqual(['travel:read']);
  });
});
