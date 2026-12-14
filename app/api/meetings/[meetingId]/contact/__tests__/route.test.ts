import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const { verifyUser, assertCanUseMeetings, from } = vi.hoisted(() => ({
  verifyUser: vi.fn(),
  assertCanUseMeetings: vi.fn(),
  from: vi.fn(),
}));

vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...args: unknown[]) => verifyUser(...args) }));
vi.mock('@/lib/billing/serverEntitlements', () => ({
  assertCanUseMeetings: (...args: unknown[]) => assertCanUseMeetings(...args),
}));
vi.mock('@/lib/supabaseAdmin', () => ({ supabaseAdmin: { from: (...args: unknown[]) => from(...args) } }));

import { POST } from '@/app/api/meetings/[meetingId]/contact/route';

const meetingId = 'b3f0d1c2-3a4b-4c5d-8e6f-708192a3b4c5';

function request(body: unknown = {}) {
  return new NextRequest(`https://dokkit.space/app/api/meetings/${meetingId}/contact`, {
    method: 'POST',
    headers: { authorization: 'Bearer test', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function query(result: unknown) {
  const q: any = {
    select: vi.fn(() => q),
    eq: vi.fn(() => q),
    order: vi.fn(() => q),
    update: vi.fn(() => q),
    insert: vi.fn(() => q),
    maybeSingle: vi.fn().mockResolvedValue({ data: result, error: null }),
    single: vi.fn().mockResolvedValue({ data: result, error: null }),
  };
  q.then = (resolve: (value: unknown) => void) => resolve({ data: result, error: null });
  return q;
}

function wire(tables: { meetings: unknown[]; contacts: unknown[] }) {
  const queues = { meetings: [...tables.meetings], contacts: [...tables.contacts] };
  const used: Record<string, any[]> = { meetings: [], contacts: [] };
  from.mockImplementation((table: string) => {
    const next = queues[table as 'meetings' | 'contacts']?.shift();
    const q = query(next ?? null);
    used[table]?.push(q);
    return q;
  });
  return used;
}

const meeting = { id: meetingId, contact_id: null };
const contact = { id: 'contact-1', name: 'Ann Price', phone: null, email: 'ann@example.com' };

describe('meeting client contact', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    verifyUser.mockResolvedValue({ ok: true, userId: 'owner-1' });
    assertCanUseMeetings.mockResolvedValue({ ok: true });
  });

  it('creates one client row and links the commitment to it', async () => {
    const used = wire({
      meetings: [meeting, null, { id: meetingId, contact_id: 'contact-1' }],
      contacts: [[], contact, [contact]],
    });

    const response = await POST(request({ name: 'Ann Price', phone: '07700 900123', email: 'ann@example.com' }), { params: { meetingId } });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.verified).toBe(true);
    expect(body.contact.id).toBe('contact-1');
    expect(used.contacts[1].insert).toHaveBeenCalledWith({
      user_id: 'owner-1',
      name: 'Ann Price',
      phone: '07700 900123',
      email: 'ann@example.com',
    });
    expect(used.meetings[1].update).toHaveBeenCalledWith(
      expect.objectContaining({ contact_id: 'contact-1' })
    );
  });

  it('finds the same client by name in another case and fills a blank phone', async () => {
    const stored = { id: 'contact-1', name: 'Ann Price', phone: null, email: 'ann@example.com' };
    const filled = { ...stored, phone: '07700 900123' };
    const used = wire({
      meetings: [meeting, null, { id: meetingId, contact_id: 'contact-1' }],
      contacts: [[stored], null, [filled]],
    });

    const response = await POST(request({ name: ' ann  PRICE ', phone: '07700 900123' }), { params: { meetingId } });
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.contact.phone).toBe('07700 900123');
    expect(used.contacts[1].update).toHaveBeenCalledWith(
      expect.objectContaining({ phone: '07700 900123', email: 'ann@example.com' })
    );
  });

  it('never overwrites a stored phone or email', async () => {
    const stored = { id: 'contact-1', name: 'Ann Price', phone: '07700 900123', email: 'ann@example.com' };
    const used = wire({
      meetings: [meeting, null, { id: meetingId, contact_id: 'contact-1' }],
      contacts: [[stored], [stored]],
    });

    const response = await POST(
      request({ name: 'Ann Price', phone: '0161 000 0000', email: 'other@example.com' }),
      { params: { meetingId } }
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.contact).toEqual(stored);
    expect(used.contacts[1].update).not.toHaveBeenCalled();
  });

  it('needs a name and an honest email', async () => {
    from.mockImplementation(() => query(null));

    const noName = await POST(request({ name: '   ' }), { params: { meetingId } });
    expect(noName.status).toBe(400);

    const badEmail = await POST(request({ name: 'Ann Price', email: 'not-an-address' }), { params: { meetingId } });
    expect(badEmail.status).toBe(400);

    const badPhone = await POST(request({ name: 'Ann Price', phone: 'call me' }), { params: { meetingId } });
    expect(badPhone.status).toBe(400);
  });

  it('does nothing when the commitment is not yours', async () => {
    const used = wire({ meetings: [null], contacts: [] });

    const response = await POST(request({ name: 'Ann Price' }), { params: { meetingId } });

    expect(response.status).toBe(404);
    expect(used.contacts).toHaveLength(0);
  });
});
