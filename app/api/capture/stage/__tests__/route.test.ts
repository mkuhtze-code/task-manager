import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({
  verify: vi.fn(),
  stage: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
  insert: vi.fn(),
  deleteProposal: vi.fn(),
}));
vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...args: unknown[]) => mocks.verify(...args) }));
vi.mock('@/lib/capture/stage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/capture/stage')>();
  return { ...actual, stageCapture: (...args: unknown[]) => mocks.stage(...args) };
});
vi.mock('@/lib/supabaseAdmin', () => ({
  supabaseAdmin: {
    storage: {
      from: () => ({
        upload: (...args: unknown[]) => mocks.upload(...args),
        remove: (...args: unknown[]) => mocks.remove(...args),
      }),
    },
    from: () => ({
      insert: (...args: unknown[]) => {
        mocks.insert(...args);
        const rows = args[0] as Array<Record<string, unknown>>;
        return {
          select: () => Promise.resolve({
            data: rows.map((row, index) => ({ id: `attachment-${index}`, ...row })),
            error: null,
          }),
        };
      },
      delete: () => {
        mocks.deleteProposal();
        return { eq: () => ({ eq: () => Promise.resolve({ error: null }) }) };
      },
    }),
  },
}));

import {
  SHARED_TOO_LARGE_MESSAGE,
  SHARED_UPLOAD_FAILED_MESSAGE,
} from '@/lib/integrations/inboundEmailAttachments';
import { POST } from '@/app/api/capture/stage/route';

function request(body: unknown) {
  return new NextRequest('https://dokkit.space/app/api/capture/stage', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer token' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/capture/stage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verify.mockResolvedValue({ ok: true, userId: 'user-1', email: 'owner@example.com' });
    mocks.stage.mockResolvedValue({ id: 'batch-1', proposals: [{ proposalId: 'p1' }], duplicate: false });
    mocks.upload.mockResolvedValue({ error: null });
    mocks.remove.mockResolvedValue({ error: null });
  });

  function multipartRequest(fields: Record<string, string>, files: File[]) {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.append(key, value);
    for (const file of files) form.append('file', file, file.name);
    return new NextRequest('https://dokkit.space/app/api/capture/stage', {
      method: 'POST',
      headers: { authorization: 'Bearer token' },
      body: form,
    });
  }

  it('routes a native Android capture into the reviewed pipeline with its source', async () => {
    const response = await POST(request({ source: 'native', text: 'Call Ben tomorrow at 9', requestId: 'native-1' }));
    expect(response.status).toBe(201);
    expect(mocks.stage).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'user-1',
      source: 'native',
      rawText: 'Call Ben tomorrow at 9',
      captureText: 'Call Ben tomorrow at 9',
      provenance: expect.objectContaining({ sourceLabel: 'Android share or capture' }),
      keepRawDraft: true,
    }));
  });

  it('routes a shared record with title, text and link kept as provenance', async () => {
    const response = await POST(request({ source: 'shared_record', title: 'Site notice', text: 'Check the gate', url: 'https://example.com/notice' }));
    expect(response.status).toBe(201);
    expect(mocks.stage).toHaveBeenCalledWith(expect.objectContaining({
      source: 'shared_record',
      rawText: 'Site notice\nCheck the gate\nhttps://example.com/notice',
      provenance: {
        sourceLabel: 'Shared record',
        lines: ['Title: Site notice', 'Shared link: https://example.com/notice'],
      },
    }));
  });

  it('routes a meeting voice note and keeps the meeting link and audio reference', async () => {
    const response = await POST(request({
      source: 'meeting_voice',
      text: 'Order the replacement valve by Friday',
      meetingId: 'meeting-42',
      meetingLabel: 'Site visit',
      attachmentReference: 'idb://voice-note-1',
      transcriptionNote: 'Transcribed from meeting audio.',
    }));
    expect(response.status).toBe(201);
    expect(mocks.stage).toHaveBeenCalledWith(expect.objectContaining({
      source: 'meeting_voice',
      captureText: 'Order the replacement valve by Friday',
      provenance: {
        sourceLabel: 'Meeting voice note',
        lines: [
          'Attachment reference: idb://voice-note-1',
          'Meeting: Site visit (/meetings/meeting-42)',
          'Transcribed from meeting audio.',
        ],
      },
    }));
  });

  it('requires a meeting link for a meeting voice note', async () => {
    const response = await POST(request({ source: 'meeting_voice', text: 'Order a valve' }));
    expect(response.status).toBe(400);
    expect(mocks.stage).not.toHaveBeenCalled();
  });

  it('rejects an unknown capture source without staging', async () => {
    const response = await POST(request({ source: 'shortcut', text: 'Call Ben' }));
    expect(response.status).toBe(400);
    expect(mocks.stage).not.toHaveBeenCalled();
  });

  it('rejects an unauthenticated caller', async () => {
    mocks.verify.mockResolvedValue({ ok: false, error: 'Missing authorization token', status: 401 });
    const response = await POST(request({ source: 'native', text: 'Call Ben' }));
    expect(response.status).toBe(401);
    expect(mocks.stage).not.toHaveBeenCalled();
  });

  it('uploads shared image and PDF bytes to the existing capture bucket and links them to the batch', async () => {
    const image = new File([new Uint8Array([1, 2, 3])], 'gate.jpg', { type: 'image/jpeg' });
    const pdf = new File([new TextEncoder().encode('%PDF-1.4\n(Check the gate) Tj')], 'quote.pdf', { type: 'application/pdf' });
    const response = await POST(multipartRequest({
      source: 'shared_record',
      title: 'Site photos',
      text: 'Check the gate',
      requestId: 'share-1',
      timeZone: 'Pacific/Auckland',
    }, [image, pdf]));
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body).toMatchObject({ saved: true, batchId: 'batch-1', attachments: 2 });

    expect(mocks.upload).toHaveBeenCalledTimes(2);
    const firstPath = mocks.upload.mock.calls[0][0] as string;
    const secondPath = mocks.upload.mock.calls[1][0] as string;
    expect(firstPath).toMatch(/^user-1\/shared\/.+_gate\.jpg$/);
    expect(secondPath).toMatch(/^user-1\/shared\/.+_quote\.pdf$/);
    expect(mocks.upload.mock.calls[0][1]).toEqual(new Uint8Array([1, 2, 3]));
    expect(mocks.upload.mock.calls[0][2]).toMatchObject({ contentType: 'image/jpeg', upsert: false });
    expect(mocks.upload.mock.calls[1][2]).toMatchObject({ contentType: 'application/pdf', upsert: false });

    const rows = mocks.insert.mock.calls[0][0] as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      user_id: 'user-1',
      inbound_message_id: null,
      proposal_batch_id: 'batch-1',
      filename: 'gate.jpg',
      content_type: 'image/jpeg',
      storage_path: firstPath,
    });
    expect(rows[1]).toMatchObject({ filename: 'quote.pdf', content_type: 'application/pdf' });
    expect(mocks.stage).toHaveBeenCalledWith(expect.objectContaining({
      source: 'shared_record',
      rawText: 'Site photos\nCheck the gate',
      provenance: expect.objectContaining({
        sourceLabel: 'Shared record',
        lines: expect.arrayContaining([
          'Title: Site photos',
          expect.stringContaining('Attachment: gate.jpg'),
          expect.stringContaining('Attachment: quote.pdf'),
        ]),
      }),
    }));
  });

  it('rejects a shared file over 10 MB with a friendly Dokkit message before upload', async () => {
    const huge = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'huge.pdf', { type: 'application/pdf' });
    const response = await POST(multipartRequest({ source: 'shared_record', text: 'Too big' }, [huge]));
    expect(response.status).toBe(413);
    const body = await response.json();
    expect(body.error).toBe(SHARED_TOO_LARGE_MESSAGE);
    expect(body.error).toContain('Dokkit');
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.stage).not.toHaveBeenCalled();
  });

  it('returns a friendly Dokkit message when the shared upload fails', async () => {
    mocks.upload.mockResolvedValue({ error: { message: 'storage down' } });
    const image = new File([new Uint8Array([1, 2, 3])], 'gate.jpg', { type: 'image/jpeg' });
    const response = await POST(multipartRequest({
      source: 'shared_record',
      title: 'Site photos',
      text: 'Check the gate',
    }, [image]));
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.error).toBe(SHARED_UPLOAD_FAILED_MESSAGE);
    expect(body.error).toContain('Dokkit');
    expect(mocks.stage).not.toHaveBeenCalled();
  });
});
