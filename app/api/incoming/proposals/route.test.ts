import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  verifyUser: vi.fn(),
  createSignedUrl: vi.fn(),
}));

vi.mock('@/lib/supabaseAdmin', () => ({
  supabaseAdmin: {
    from: (...args: unknown[]) => mocks.from(...args),
    storage: {
      from: () => ({
        createSignedUrl: (...args: unknown[]) => mocks.createSignedUrl(...args),
      }),
    },
  },
}));
vi.mock('@/lib/verifyUser', () => ({
  verifyUser: (...args: unknown[]) => mocks.verifyUser(...args),
}));

import { GET } from './route';

function query(data: unknown, error: unknown = null) {
  const builder: any = {};
  for (const method of ['select', 'eq', 'in', 'gt', 'order', 'limit']) {
    builder[method] = vi.fn(() => builder);
  }
  builder.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
    Promise.resolve({ data, error }).then(resolve, reject);
  return builder;
}

describe('Incoming attention summary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifyUser.mockResolvedValue({ ok: true, userId: 'user-1' });
    mocks.from.mockImplementation((table: string) => {
      if (table !== 'integration_proposals') throw new Error('Summary must not load linked email or attachment data.');
      return query([
        { proposals: [
          { status: 'pending' },
          { status: 'blocked' },
          { status: 'created' },
          { status: 'excluded' },
        ] },
        { proposals: [{ status: 'pending' }] },
      ]);
    });
  });

  it('counts reviewable proposals without loading email messages or signed attachments', async () => {
    const request = new NextRequest('https://dokkit.space/app/api/incoming/proposals?summary=1');
    const response = await GET(request);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({ count: 3 });
    expect(mocks.from).toHaveBeenCalledOnce();
    expect(mocks.from).toHaveBeenCalledWith('integration_proposals');
    expect(mocks.from.mock.results[0].value.select).toHaveBeenCalledWith('proposals');
  });

  it('loads and signs shared capture attachments for their proposal batch', async () => {
    const now = new Date().toISOString();
    mocks.createSignedUrl.mockResolvedValue({ data: { signedUrl: 'https://signed.example/gate.jpg' } });
    mocks.from.mockImplementation((table: string) => {
      if (table === 'integration_proposals') {
        return query([{
          id: 'batch-1',
          source: 'shared_record',
          raw_text: 'Site photos',
          proposals: [{ proposalId: 'p1', summary: 'Site photos', status: 'pending' }],
          status: 'needs_review',
          created_at: now,
          expires_at: now,
        }]);
      }
      if (table === 'inbound_messages') return query([]);
      if (table === 'inbound_email_attachments') {
        return query([{
          id: 'att-1',
          proposal_batch_id: 'batch-1',
          filename: 'gate.jpg',
          content_type: 'image/jpeg',
          size_bytes: 2048,
          storage_path: 'user-1/shared/group/gate.jpg',
          extraction_status: 'unsupported',
          extracted_text: '',
        }]);
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const request = new NextRequest('https://dokkit.space/app/api/incoming/proposals');
    const response = await GET(request);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.proposals[0].email).toBeNull();
    expect(body.proposals[0].attachments).toEqual([{
      id: 'att-1',
      filename: 'gate.jpg',
      content_type: 'image/jpeg',
      size_bytes: 2048,
      extraction_status: 'unsupported',
      extracted_text: '',
      url: 'https://signed.example/gate.jpg',
    }]);
    expect(mocks.createSignedUrl).toHaveBeenCalledWith(
      'user-1/shared/group/gate.jpg',
      3600,
      { download: false },
    );
  });
});
