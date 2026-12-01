import { describe, expect, it } from 'vitest';
import { hasOAuthClientIdClaim } from '../oauthAccessToken';

function unsignedJwt(payload: Record<string, unknown>) {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return encode({ alg: 'none', typ: 'JWT' }) + '.' + encode(payload) + '.signature';
}

describe('Supabase OAuth access-token identification', () => {
  it('recognises an OAuth token carrying client_id', () => {
    expect(hasOAuthClientIdClaim(unsignedJwt({ sub: 'user-1', client_id: 'claude-client' }))).toBe(true);
  });

  it('does not classify ordinary Dokkit browser sessions as OAuth', () => {
    expect(hasOAuthClientIdClaim(unsignedJwt({ sub: 'user-1', role: 'authenticated' }))).toBe(false);
  });

  it('fails closed for malformed tokens', () => {
    expect(hasOAuthClientIdClaim('not-a-jwt')).toBe(false);
  });
});
