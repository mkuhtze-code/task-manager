import { describe, expect, it, vi } from 'vitest';
import {
  CONTACT_FALLBACK_ERROR,
  buildContactPayload,
  plainContactError,
  submitContact,
  validateContact,
  type ContactDraft,
} from '../contact';

function draft(overrides: Partial<ContactDraft> = {}): ContactDraft {
  return {
    kind: 'feedback',
    message: 'The update worked well on site today.',
    email: '',
    ...overrides,
  };
}

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

describe('contact form validation', () => {
  it('accepts a short message with an optional blank email', () => {
    expect(validateContact(draft())).toEqual({});
    expect(validateContact(draft({ kind: 'bug' }))).toEqual({});
    expect(validateContact(draft({ kind: 'idea', email: 'owner@example.co.nz' }))).toEqual({});
  });

  it('asks for a real message and a sensible email when one is given', () => {
    expect(validateContact(draft({ message: '  ' })).message).toMatch(/short message/i);
    expect(validateContact(draft({ message: 'x'.repeat(8001) })).message).toMatch(/too long/i);
    expect(validateContact(draft({ email: 'not-an-email' })).email).toMatch(/email address/i);
    expect(validateContact(draft({ kind: 'other' as never })).kind).toMatch(/feedback, bug or idea/i);
  });

  it('maps the kind to the subject line the inbox already reads', () => {
    expect(buildContactPayload(draft({ kind: 'feedback' }))).toEqual({
      subject: 'Feedback',
      message: 'The update worked well on site today.',
      pageContext: 'app/help/contact',
    });
    expect(buildContactPayload(draft({ kind: 'bug', email: 'owner@example.co.nz' }))).toEqual({
      subject: 'Bug report',
      message: 'The update worked well on site today.',
      email: 'owner@example.co.nz',
      pageContext: 'app/help/contact',
    });
    expect(buildContactPayload(draft({ kind: 'idea' })).subject).toBe('Idea');
  });
});

describe('contact submit', () => {
  it('posts to the existing contact route with the signed-in token and returns ok', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { ok: true, id: 'fb-1' }));
    const result = await submitContact(
      draft({ kind: 'bug', message: 'Calendar moved a meeting.', email: 'owner@example.co.nz' }),
      { token: 'access-token', fetchImpl: fetchMock as unknown as typeof fetch },
    );
    expect(result).toEqual({ ok: true });

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/api\/contact$/);
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      'Content-Type': 'application/json',
      Authorization: 'Bearer access-token',
    });
    expect(JSON.parse(init.body)).toEqual({
      subject: 'Bug report',
      message: 'Calendar moved a meeting.',
      email: 'owner@example.co.nz',
      pageContext: 'app/help/contact',
    });
  });

  it('shows a plain API error and never leaks database detail', async () => {
    const plain = vi
      .fn()
      .mockResolvedValue(jsonResponse(429, { error: 'Too many messages. Try again in a minute.' }));
    expect(await submitContact(draft(), { fetchImpl: plain as unknown as typeof fetch })).toEqual({
      ok: false,
      error: 'Too many messages. Try again in a minute.',
    });

    const leaky = vi
      .fn()
      .mockResolvedValue(jsonResponse(500, { error: 'postgres error: violates row-level security' }));
    expect(await submitContact(draft(), { fetchImpl: leaky as unknown as typeof fetch })).toEqual({
      ok: false,
      error: CONTACT_FALLBACK_ERROR,
    });
  });

  it('keeps the draft and gives a clear error when the network fails', async () => {
    const failing = vi.fn().mockRejectedValue(new Error('network down'));
    expect(await submitContact(draft(), { fetchImpl: failing as unknown as typeof fetch })).toEqual({
      ok: false,
      error: CONTACT_FALLBACK_ERROR,
    });
  });

  it('does not send invalid messages', async () => {
    const fetchMock = vi.fn();
    const result = await submitContact(draft({ message: ' ' }), {
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(result.ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sanitises error copy', () => {
    expect(plainContactError('Try again shortly.')).toBe('Try again shortly.');
    expect(plainContactError('{ "code": "PGRST" }')).toBe(CONTACT_FALLBACK_ERROR);
    expect(plainContactError(undefined)).toBe(CONTACT_FALLBACK_ERROR);
  });
});
