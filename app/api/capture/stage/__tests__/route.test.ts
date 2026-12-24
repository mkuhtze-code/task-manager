import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks = vi.hoisted(() => ({ verify: vi.fn(), stage: vi.fn() }));
vi.mock('@/lib/verifyUser', () => ({ verifyUser: (...args: unknown[]) => mocks.verify(...args) }));
vi.mock('@/lib/capture/stage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/capture/stage')>();
  return { ...actual, stageCapture: (...args: unknown[]) => mocks.stage(...args) };
});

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
  });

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
});
