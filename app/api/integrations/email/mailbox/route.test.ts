import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => {
  process.env.INBOUND_EMAIL_DOMAIN = 'inbox.dokkit.space';
  return {
    verify: vi.fn(), from: vi.fn(), inserted: null as any, updated: null as any,
    insertError: null as any, updateError: null as any, existing: null as any,
  };
});
vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...args: unknown[]) => mocks.verify(...args) }));
vi.mock('@/lib/supabaseAdmin', () => ({ supabaseAdmin: { from: (...args: unknown[]) => mocks.from(...args) } }));
import { POST, PATCH } from './route';

function req(method: string, body?: unknown) {
  return new NextRequest('https://dokkit.space/app/api/integrations/email/mailbox', {
    method, headers: { 'content-type': 'application/json', authorization: 'Bearer test' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe('inbound mailbox address API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.INBOUND_EMAIL_DOMAIN = 'inbox.dokkit.space';
    mocks.verify.mockResolvedValue({ ok: true, userId: 'user-1' });
    mocks.inserted = null; mocks.updated = null; mocks.insertError = null; mocks.updateError = null; mocks.existing = null;
    mocks.from.mockImplementation((table: string) => {
      const q: any = {
        select: () => q, eq: () => q,
        insert: (value: any) => { mocks.inserted = value; return q; },
        update: (value: any) => { mocks.updated = value; return q; },
        maybeSingle: async () => ({ data: table === 'inbound_mailboxes' ? (mocks.updated ? { ...(mocks.existing ?? {}), ...mocks.updated } : mocks.existing) : null, error: mocks.updateError }),
        single: async () => ({ data: mocks.insertError ? null : { local_part: mocks.inserted?.local_part }, error: mocks.insertError }),
      };
      return q;
    });
  });
  it('creates a requested readable address on the configured domain', async () => {
    const response = await POST(req('POST', { localPart: 'MilesK' }));
    expect(response.status).toBe(201);
    expect(mocks.inserted).toMatchObject({ user_id: 'user-1', local_part: 'milesk' });
    expect(await response.json()).toMatchObject({ address: 'milesk@inbox.dokkit.space' });
  });
  it('rejects reserved or malformed local parts', async () => {
    expect((await POST(req('POST', { localPart: 'support' }))).status).toBe(400);
    expect((await POST(req('POST', { localPart: 'miles k' }))).status).toBe(400);
    expect(mocks.inserted).toBeNull();
  });
  it('returns a conflict when the requested address is already claimed', async () => {
    mocks.insertError = { code: '23505' };
    expect((await POST(req('POST', { localPart: 'milesk' }))).status).toBe(409);
  });
  it('returns a conflict when a rename collides with another mailbox', async () => {
    mocks.existing = { local_part: 'oldrandom', allow_from: null };
    mocks.updateError = { code: '23505' };
    expect((await PATCH(req('PATCH', { localPart: 'milesk' }))).status).toBe(409);
  });
  it('renames an existing mailbox without changing its mailbox identity', async () => {
    mocks.existing = { local_part: 'oldrandom', allow_from: null };
    const response = await PATCH(req('PATCH', { localPart: 'miles.kuhtze' }));
    expect(response.status).toBe(200);
    expect(mocks.updated).toMatchObject({ local_part: 'miles.kuhtze' });
    expect(await response.json()).toMatchObject({ address: 'miles.kuhtze@inbox.dokkit.space' });
  });
  it('preserves the sender allow-list update contract', async () => {
    mocks.existing = { local_part: 'milesk', allow_from: null };
    const response = await PATCH(req('PATCH', { allowFrom: ['client@example.com'] }));
    expect(response.status).toBe(200);
    expect(mocks.updated).toMatchObject({ allow_from: ['client@example.com'] });
  });
});
