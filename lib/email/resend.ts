/**
 * Transactional email via Resend (https://resend.com).
 * Configure:
 *   RESEND_API_KEY
 *   EMAIL_FROM          e.g. "Dokkit <noreply@dokkit.space>"
 *   CONTACT_INBOX       e.g. support@dokkit.space (receives contact form)
 *
 * Temporary failures (429, 5xx, network errors) are retried twice with a short
 * backoff. Permanent failures (bad API key, bad sender) fail at once with a
 * message that says what to fix. Failures are logged; callers should not block
 * the user on email errors.
 */

import { logError } from '@/lib/logError';

export type SendEmailParams = {
  to: string | string[];
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  tags?: { name: string; value: string }[];
};

const DEFAULT_EMAIL_FROM = 'Dokkit <noreply@dokkit.space>';
const RESEND_ENDPOINT = 'https://api.resend.com/emails';

/** Wait before each retry. The first attempt runs at once. */
export const EMAIL_RETRY_DELAYS_MS = [250, 750] as const;

export function isEmailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

export function contactInbox(): string {
  return (
    process.env.CONTACT_INBOX?.trim() ||
    process.env.SUPPORT_EMAIL?.trim() ||
    'support@dokkit.space'
  );
}

export function emailFrom(): string {
  const configured = process.env.EMAIL_FROM?.trim();
  if (!configured || /[\r\n]/.test(configured)) return DEFAULT_EMAIL_FROM;
  return configured;
}

/** 408, 429 and 5xx are temporary. Other 4xx responses will fail again. */
export function isRetryableEmailStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

/** Turn a Resend error into a message that names the setting to fix. */
export function describeResendFailure(status: number, message?: string): string {
  const detail = message?.trim();
  if (status === 401 || status === 403) {
    return 'Resend rejected the API key. Update RESEND_API_KEY in Vercel and the Supabase SMTP password.';
  }
  if (status === 422 && detail && /\bfrom\b/i.test(detail)) {
    return `Resend rejected the sender address (${detail}). Set EMAIL_FROM to a verified address on dokkit.space, such as ${DEFAULT_EMAIL_FROM}.`;
  }
  if (!detail) return `Resend HTTP ${status}`;
  return detail;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function sendEmail(
  params: SendEmailParams
): Promise<{ ok: true; id?: string } | { ok: false; error: string }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    return { ok: false, error: 'RESEND_API_KEY is not configured' };
  }

  const to = Array.isArray(params.to) ? params.to : [params.to];
  if (to.length === 0) {
    return { ok: false, error: 'No recipients' };
  }

  let lastError = 'Send failed';

  for (let attempt = 0; attempt <= EMAIL_RETRY_DELAYS_MS.length; attempt++) {
    try {
      const res = await fetch(RESEND_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: emailFrom(),
          to,
          subject: params.subject,
          html: params.html,
          text: params.text,
          reply_to: params.replyTo,
          tags: params.tags,
        }),
      });

      const body = await res.json().catch(() => ({}));
      if (res.ok) {
        return { ok: true, id: typeof body?.id === 'string' ? body.id : undefined };
      }

      const rawMessage =
        typeof body?.message === 'string' ? body.message : undefined;
      const error = describeResendFailure(res.status, rawMessage);
      lastError = error;

      if (
        isRetryableEmailStatus(res.status) &&
        attempt < EMAIL_RETRY_DELAYS_MS.length
      ) {
        await sleep(EMAIL_RETRY_DELAYS_MS[attempt]);
        continue;
      }

      await logError('server', 'email:resend', new Error(error), {
        status: res.status,
        subject: params.subject,
      });
      return { ok: false, error };
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Send failed';
      if (attempt < EMAIL_RETRY_DELAYS_MS.length) {
        await sleep(EMAIL_RETRY_DELAYS_MS[attempt]);
        continue;
      }
      await logError('server', 'email:resend', err, { subject: params.subject });
      return { ok: false, error: lastError };
    }
  }

  return { ok: false, error: lastError };
}
