import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ authedFetch: vi.fn() }));
vi.mock('@/lib/supabaseClient', () => ({
  supabase: { auth: { getSession: vi.fn(async () => ({ data: { session: { access_token: 'owner-token' } } })) } },
}));
vi.mock('@/lib/authedFetch', () => ({
  apiUrl: (path: string) => `/app${path}`,
  authedFetch: (...args: unknown[]) => mocks.authedFetch(...args),
}));

import { stageMeetingVoiceNote } from '../meetingVoice';

describe('stageMeetingVoiceNote', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authedFetch.mockResolvedValue({ saved: true });
  });

  it('transcribes an audio-only meeting voice note and stages it with the meeting link', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ text: 'Order the replacement valve by Friday' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await stageMeetingVoiceNote({
      meetingId: 'meeting-42',
      meetingLabel: 'Site visit',
      text: '',
      audio: { uri: 'idb://voice-1', mime: 'audio/webm', blob: new Blob(['audio'], { type: 'audio/webm' }) },
      requestId: 'voice-request-1',
    });
    expect(result).toEqual({ saved: true });
    expect(fetchMock).toHaveBeenCalledWith('/app/api/stt', expect.objectContaining({ method: 'POST' }));
    expect(mocks.authedFetch).toHaveBeenCalledWith('/api/capture/stage', expect.objectContaining({
      source: 'meeting_voice',
      text: 'Order the replacement valve by Friday',
      meetingId: 'meeting-42',
      meetingLabel: 'Site visit',
      attachmentReference: 'idb://voice-1',
      requestId: 'voice-request-1',
    }));
    vi.unstubAllGlobals();
  });

  it('still stages a voice note with a plain note when speech-to-text is not configured', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      error: 'Cloud STT is not configured.',
      not_configured: true,
    }), { status: 503, headers: { 'content-type': 'application/json' } })));
    await stageMeetingVoiceNote({
      meetingId: 'meeting-42',
      text: '',
      audio: { uri: 'idb://voice-2', mime: 'audio/webm', blob: new Blob(['audio'], { type: 'audio/webm' }) },
      requestId: 'voice-request-2',
    });
    expect(mocks.authedFetch).toHaveBeenCalledWith('/api/capture/stage', expect.objectContaining({
      source: 'meeting_voice',
      meetingId: 'meeting-42',
      attachmentReference: 'idb://voice-2',
      text: 'Meeting voice note (audio saved with the meeting; no transcript was available).',
      transcriptionNote: expect.stringContaining('speech-to-text is not configured'),
    }));
    vi.unstubAllGlobals();
  });
});
