import { afterEach, describe, expect, it, vi } from 'vitest';

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock('@/lib/supabaseClient', () => ({
  supabase: { auth: { getSession } },
}));

import { requestCaptureEnrichment } from '../client';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('requestCaptureEnrichment', () => {
  it('sends the Supabase bearer token to the app-base-path API route', async () => {
    getSession.mockResolvedValue({
      data: { session: { access_token: 'test-access-token' } },
      error: null,
    });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        proposal: {
          title: 'Prepare the client review',
          items: ['Check the figures with Sarah', 'Update the proposal'],
          confidence: 0.9,
        },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await requestCaptureEnrichment({ raw: 'Check figures with Sarah and update the proposal' });

    expect(fetchMock).toHaveBeenCalledWith('/app/api/enrich-capture', expect.objectContaining({
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test-access-token',
      },
    }));
    expect(result?.items).toEqual(['Check the figures with Sarah', 'Update the proposal']);
  });

  it('does not call the route when there is no authenticated session', async () => {
    getSession.mockResolvedValue({ data: { session: null }, error: null });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(requestCaptureEnrichment({ raw: 'Call Sarah and email James' })).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fails open when the authenticated route rejects the request', async () => {
    getSession.mockResolvedValue({
      data: { session: { access_token: 'test-access-token' } },
      error: null,
    });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401 }));

    await expect(requestCaptureEnrichment({ raw: 'Call Sarah and email James' })).resolves.toBeNull();
  });
});
