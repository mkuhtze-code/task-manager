import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  logError: vi.fn(),
}));

vi.mock('@/lib/logError', () => ({
  logError: (...args: unknown[]) => mocks.logError(...args),
}));

import {
  EMAIL_RETRY_DELAYS_MS,
  contactInbox,
  describeResendFailure,
  emailFrom,
  isEmailConfigured,
  isRetryableEmailStatus,
  sendEmail,
} from './resend';

const originalFetch = global.fetch;
const originalKey = process.env.RESEND_API_KEY;
const originalFrom = process.env.EMAIL_FROM;
const originalInbox = process.env.CONTACT_INBOX;
const originalSupport = process.env.SUPPORT_EMAIL;

function response(status: number, body: unknown = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

const MESSAGE = {
  to: 'user@example.com',
  subject: 'Hello',
  html: '<p>Hello</p>',
  text: 'Hello',
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  global.fetch = originalFetch;
  vi.useRealTimers();
  if (originalKey === undefined) delete process.env.RESEND_API_KEY;
  else process.env.RESEND_API_KEY = originalKey;
  if (originalFrom === undefined) delete process.env.EMAIL_FROM;
  else process.env.EMAIL_FROM = originalFrom;
  if (originalInbox === undefined) delete process.env.CONTACT_INBOX;
  else process.env.CONTACT_INBOX = originalInbox;
  if (originalSupport === undefined) delete process.env.SUPPORT_EMAIL;
  else process.env.SUPPORT_EMAIL = originalSupport;
});

describe('email configuration', () => {
  it('uses a working default sender when EMAIL_FROM is missing or broken', () => {
    delete process.env.EMAIL_FROM;
    expect(emailFrom()).toBe('Dokkit <noreply@dokkit.space>');

    process.env.EMAIL_FROM = '   ';
    expect(emailFrom()).toBe('Dokkit <noreply@dokkit.space>');

    process.env.EMAIL_FROM = 'Dokkit <noreply@dokkit.space>\r\nBcc: x@y.z';
    expect(emailFrom()).toBe('Dokkit <noreply@dokkit.space>');
  });

  it('treats a configured API key as enough, because EMAIL_FROM has a default', () => {
    delete process.env.RESEND_API_KEY;
    expect(isEmailConfigured()).toBe(false);

    process.env.RESEND_API_KEY = '  ';
    expect(isEmailConfigured()).toBe(false);

    process.env.RESEND_API_KEY = 're_test_key';
    delete process.env.EMAIL_FROM;
    expect(isEmailConfigured()).toBe(true);
  });

  it('falls back to the support inbox and cleans empty values', () => {
    process.env.CONTACT_INBOX = ' ';
    process.env.SUPPORT_EMAIL = 'help@dokkit.space';
    expect(contactInbox()).toBe('help@dokkit.space');
  });
});

describe('sendEmail error handling', () => {
  it('returns a clear error when the API key or recipient is missing', async () => {
    delete process.env.RESEND_API_KEY;
    const noKey = await sendEmail(MESSAGE);
    expect(noKey).toEqual({ ok: false, error: 'RESEND_API_KEY is not configured' });

    process.env.RESEND_API_KEY = 're_test_key';
    const noRecipient = await sendEmail({ ...MESSAGE, to: [] });
    expect(noRecipient).toEqual({ ok: false, error: 'No recipients' });
  });

  it('does not retry a rejected API key and names the setting to fix', async () => {
    process.env.RESEND_API_KEY = 're_bad_key';
    const fetchMock = vi.fn().mockResolvedValue(
      response(401, { message: 'API key is invalid' })
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await sendEmail(MESSAGE);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain('RESEND_API_KEY');
      expect(result.error).toContain('Supabase SMTP');
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(mocks.logError).toHaveBeenCalledWith(
      'server',
      'email:resend',
      expect.any(Error),
      expect.objectContaining({ status: 401, subject: 'Hello' })
    );
  });

  it('names EMAIL_FROM when Resend rejects the sender address', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    global.fetch = vi.fn().mockResolvedValue(
      response(422, { message: 'Invalid `from` field: domain not verified' })
    ) as unknown as typeof fetch;

    const result = await sendEmail(MESSAGE);

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain('EMAIL_FROM');
      expect(result.error).toContain('noreply@dokkit.space');
    }
  });

  it('retries temporary failures and returns the email id when a try succeeds', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response(503, { message: 'Service unavailable' }))
      .mockResolvedValueOnce(response(429, { message: 'Too many requests' }))
      .mockResolvedValueOnce(response(200, { id: 'email-1' }));
    global.fetch = fetchMock as unknown as typeof fetch;
    vi.useFakeTimers();

    const pending = sendEmail(MESSAGE);
    await vi.runAllTimersAsync();
    const result = await pending;

    expect(result).toEqual({ ok: true, id: 'email-1' });
    expect(fetchMock).toHaveBeenCalledTimes(1 + EMAIL_RETRY_DELAYS_MS.length);
    expect(mocks.logError).not.toHaveBeenCalled();
  });

  it('retries a network error and gives up after the last try', async () => {
    process.env.RESEND_API_KEY = 're_test_key';
    const fetchMock = vi.fn().mockRejectedValue(new Error('network down'));
    global.fetch = fetchMock as unknown as typeof fetch;
    vi.useFakeTimers();

    const pending = sendEmail(MESSAGE);
    await vi.runAllTimersAsync();
    const result = await pending;

    expect(result).toEqual({ ok: false, error: 'network down' });
    expect(fetchMock).toHaveBeenCalledTimes(1 + EMAIL_RETRY_DELAYS_MS.length);
    expect(mocks.logError).toHaveBeenCalledTimes(1);
  });

  it('classifies temporary statuses and Resend failures', () => {
    expect(isRetryableEmailStatus(429)).toBe(true);
    expect(isRetryableEmailStatus(500)).toBe(true);
    expect(isRetryableEmailStatus(401)).toBe(false);
    expect(isRetryableEmailStatus(422)).toBe(false);
    expect(describeResendFailure(500)).toBe('Resend HTTP 500');
    expect(describeResendFailure(400, 'bad request')).toBe('bad request');
  });
});
