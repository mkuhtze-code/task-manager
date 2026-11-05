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

describe('POST /api/enrich-capture', () => {
  beforeEach(() => {
    vi.stubEnv('CAPTURE_BOOST_ENABLED', 'true');
    vi.stubEnv('OPENROUTER_API_KEY', 'test-key');
    vi.stubEnv('OPENROUTER_MODEL', 'openai/gpt-4.1-mini');
    vi.restoreAllMocks();
  });

  it('fails open without calling the provider when disabled', async () => {
    vi.stubEnv('CAPTURE_BOOST_ENABLED', 'false');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const response = await POST(request({ raw: 'Call Sam' }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ proposal: null });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns null for invalid provider JSON', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: '{not-json' } }],
    }), { status: 200 }));
    const response = await POST(request({ raw: 'Call Sam at Main Road' }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ proposal: null });
  });

  it('returns null when provider exceeds the hard timeout', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      })
    );
    const response = await POST(request({ raw: 'Call Sam at Main Road' }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ proposal: null });
  }, 5000);
});
