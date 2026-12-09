import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/verifyUser', () => ({
  verifyUser: vi.fn(async () => ({ ok: true, userId: 'user-1' })),
}));
vi.mock('@/lib/ratelimit', () => ({
  checkRateLimit: vi.fn(async () => ({ allowed: true })),
  getClientIp: vi.fn(() => '127.0.0.1'),
}));

import { POST } from '@/app/api/enrich-capture/route';

function request(body: unknown) {
  return new NextRequest('http://localhost/api/enrich-capture', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/enrich-capture (Gemini)', () => {
  beforeEach(() => {
    vi.stubEnv('CAPTURE_BOOST_ENABLED', 'true');
    vi.stubEnv('CAPTURE_ACTS_ENABLED', 'false');
    vi.stubEnv('GEMINI_API_KEY', 'test-gemini-key');
    vi.stubEnv('GEMINI_MODEL', 'gemini-3.1-flash-lite');
    vi.restoreAllMocks();
  });

  it('fails open without calling Gemini when disabled', async () => {
    vi.stubEnv('CAPTURE_BOOST_ENABLED', 'false');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const response = await POST(request({ raw: 'Call Sam' }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ proposal: null, suggestions: null });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('fails open without a Gemini key', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const response = await POST(request({ raw: 'Call Sam' }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ proposal: null, suggestions: null });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('sends a bounded JSON-only request to Gemini and validates its proposal', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      candidates: [{
        content: {
          parts: [{
            text: JSON.stringify({
              title: 'Prepare the client review',
              items: ['Check the figures with Sarah', 'Update the proposal'],
              confidence: 0.9,
            }),
          }],
        },
      }],
    }), { status: 200 }));

    const response = await POST(request({
      raw: 'Check the figures with Sarah and update the proposal',
      activeListTitle: 'Client work',
    }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      proposal: {
        title: 'Prepare the client review',
        items: ['Check the figures with Sarah', 'Update the proposal'],
        confidence: 0.9,
      },
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent',
      expect.objectContaining({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': 'test-gemini-key',
        },
      }),
    );
    const body = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
    expect(body.generationConfig).toMatchObject({
      temperature: 0,
      maxOutputTokens: 450,
      responseMimeType: 'application/json',
    });
    expect(body.contents[0].parts[0].text).toContain('Check the figures with Sarah');
  });

  it('returns null for invalid provider JSON', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: '{not-json' }] } }],
    }), { status: 200 }));
    const response = await POST(request({ raw: 'Call Sam at Main Road' }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ proposal: null, suggestions: null });
  });

  it('does not call Gemini for acts when the act flag is off', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const response = await POST(request({ mode: 'acts', rawText: 'Call Sam', deterministicActs: [] }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ acts: [] });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('accepts only verbatim act spans when acts are enabled', async () => {
    vi.stubEnv('CAPTURE_ACTS_ENABLED', 'true');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      candidates: [{
        content: {
          parts: [{
            text: JSON.stringify({
              acts: [
                { span: 'email Sarah Friday', kind: 'action', confidence: 0.9 },
                { span: 'Email Sarah', kind: 'action', confidence: 0.9 },
              ],
            }),
          }],
        },
      }],
    }), { status: 200 }));

    const response = await POST(request({
      mode: 'acts',
      rawText: 'Call Ben before lunch and then email Sarah Friday.',
      deterministicActs: [{ rawSpan: 'Call Ben before lunch', kind: 'action', blocksTaskCreation: false }],
    }));

    expect(await response.json()).toEqual({
      acts: [{ span: 'email Sarah Friday', kind: 'action', confidence: 0.9, advisory: true }],
    });
    const body = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
    expect(body.contents[0].parts[0].text).toContain('Call Ben before lunch');
    expect(body.generationConfig.responseMimeType).toBe('application/json');
  });

  it('rejects a model act that overlaps a blocked deterministic act', async () => {
    vi.stubEnv('CAPTURE_ACTS_ENABLED', 'true');
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      candidates: [{
        content: {
          parts: [{
            text: JSON.stringify({
              acts: [{ span: 'Maybe call Ben', kind: 'action', confidence: 0.99 }],
            }),
          }],
        },
      }],
    }), { status: 200 }));

    const response = await POST(request({
      mode: 'acts',
      rawText: 'Maybe call Ben',
      deterministicActs: [{ rawSpan: 'Maybe call Ben', kind: 'unknown', blocksTaskCreation: true }],
    }));

    expect(await response.json()).toEqual({ acts: [] });
  });

  it('returns null when Gemini exceeds the hard timeout', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      })
    );
    const response = await POST(request({ raw: 'Call Sam at Main Road' }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ proposal: null, suggestions: null });
  }, 5000);
});
