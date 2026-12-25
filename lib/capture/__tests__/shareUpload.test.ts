import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
}));

vi.mock('@/lib/supabaseClient', () => ({
  supabase: { auth: { getSession: (...args: unknown[]) => mocks.getSession(...args) } },
}));

import {
  SHARED_CAPTURE_MAX_BYTES,
  SHARED_TOO_LARGE_MESSAGE,
  SHARED_TOO_MANY_MESSAGE,
  SHARED_UPLOAD_FAILED_MESSAGE,
  buildSharedCaptureFormData,
  uploadSharedCapture,
  validateSharedFiles,
} from '@/lib/capture/shareUpload';

const fields = {
  title: 'Site photos',
  text: 'Check the gate',
  url: '',
  requestId: 'share-1',
  timeZone: 'Pacific/Auckland',
};

describe('shared capture upload', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSession.mockResolvedValue({ data: { session: { access_token: 'token-1' } } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('builds the multipart upload request with the right file and fields', async () => {
    const file = new File(['jpeg-bytes'], 'site photo.jpg', { type: 'image/jpeg' });
    const form = buildSharedCaptureFormData(fields, [file]);

    expect(form.get('source')).toBe('shared_record');
    expect(form.get('title')).toBe('Site photos');
    expect(form.get('text')).toBe('Check the gate');
    expect(form.get('requestId')).toBe('share-1');
    expect(form.get('timeZone')).toBe('Pacific/Auckland');
    const uploaded = form.get('file') as File;
    expect(uploaded.name).toBe('site photo.jpg');
    expect(uploaded.type).toBe('image/jpeg');
    expect(await uploaded.text()).toBe('jpeg-bytes');
  });

  it('sends multipart bytes with the authenticated session token', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ saved: true, batchId: 'batch-1' }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const file = new File(['%PDF-1.4'], 'quote.pdf', { type: 'application/pdf' });

    const result = await uploadSharedCapture(fields, [file]);

    expect(result).toEqual({ saved: true, batchId: 'batch-1' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/app/api/capture/stage');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer token-1');
    expect(init.body).toBeInstanceOf(FormData);
    const uploaded = init.body.get('file') as File;
    expect(uploaded.name).toBe('quote.pdf');
    expect(uploaded.type).toBe('application/pdf');
    expect(await uploaded.text()).toBe('%PDF-1.4');
  });

  it('guards files over 10 MB before uploading', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const huge = { name: 'huge.pdf', type: 'application/pdf', size: SHARED_CAPTURE_MAX_BYTES + 1 };

    expect(validateSharedFiles([huge])).toBe(SHARED_TOO_LARGE_MESSAGE);
    const result = await uploadSharedCapture(fields, [huge as unknown as File]);
    expect(result).toEqual({ saved: false, error: SHARED_TOO_LARGE_MESSAGE });
    expect(SHARED_TOO_LARGE_MESSAGE).toContain('Dokkit');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('guards too many files and gives a friendly upload failure message', async () => {
    const tooMany = Array.from({ length: 6 }, (_, i) => ({
      name: `photo-${i}.jpg`,
      type: 'image/jpeg',
      size: 10,
    }));
    expect(validateSharedFiles(tooMany)).toBe(SHARED_TOO_MANY_MESSAGE);

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false,
      json: async () => ({ error: SHARED_UPLOAD_FAILED_MESSAGE }),
    }));
    const file = new File(['x'], 'site.jpg', { type: 'image/jpeg' });
    const result = await uploadSharedCapture(fields, [file]);
    expect(result).toEqual({ saved: false, error: SHARED_UPLOAD_FAILED_MESSAGE });
    expect(SHARED_UPLOAD_FAILED_MESSAGE).toContain('Dokkit');
  });
});
