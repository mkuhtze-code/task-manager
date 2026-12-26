import { apiUrl } from '@/lib/authedFetch';

/**
 * Help contact form rules. The form posts to the app's existing /api/contact
 * route, which stores a feedback row and emails the CONTACT_INBOX through the
 * existing Resend helper. No secrets are ever asked for in the app.
 */

export type ContactKind = 'feedback' | 'bug' | 'idea';

export type ContactDraft = {
  kind: ContactKind;
  message: string;
  email: string;
};

export type ContactFieldErrors = Partial<Record<keyof ContactDraft, string>>;

export const CONTACT_KINDS: { value: ContactKind; label: string; hint: string }[] = [
  { value: 'feedback', label: 'Feedback', hint: 'Tell us how Dokkit is working for you.' },
  { value: 'bug', label: 'Bug', hint: 'Something broke or did not do what you expected.' },
  { value: 'idea', label: 'Idea', hint: 'A change that would make your day easier.' },
];

export const CONTACT_SUBJECTS: Record<ContactKind, string> = {
  feedback: 'Feedback',
  bug: 'Bug report',
  idea: 'Idea',
};

export const CONTACT_MESSAGE_MAX = 8000;
export const CONTACT_EMAIL_MAX = 200;
export const CONTACT_PAGE_CONTEXT = 'app/help/contact';
export const CONTACT_FALLBACK_ERROR =
  'Could not send your message. Try again, or email support@dokkit.space.';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isContactKind(value: unknown): value is ContactKind {
  return value === 'feedback' || value === 'bug' || value === 'idea';
}

export function validateContact(draft: ContactDraft): ContactFieldErrors {
  const errors: ContactFieldErrors = {};
  const message = draft.message.trim();
  const email = draft.email.trim();

  if (!isContactKind(draft.kind)) {
    errors.kind = 'Choose feedback, bug or idea.';
  }
  if (message.length < 3) {
    errors.message = 'Write a short message.';
  } else if (message.length > CONTACT_MESSAGE_MAX) {
    errors.message = 'Message is too long. Keep it under 8,000 characters.';
  }
  // Email is optional in the app: a signed-in account already has one.
  if (email.length > 0) {
    if (!EMAIL_PATTERN.test(email) || email.length > CONTACT_EMAIL_MAX) {
      errors.email = 'Check the email address. It needs to look like name@example.co.nz.';
    }
  }
  return errors;
}

export function buildContactPayload(draft: ContactDraft, pageContext = CONTACT_PAGE_CONTEXT) {
  const kind: ContactKind = isContactKind(draft.kind) ? draft.kind : 'feedback';
  const email = draft.email.trim();
  return {
    subject: CONTACT_SUBJECTS[kind],
    message: draft.message.trim(),
    ...(email ? { email } : {}),
    pageContext,
  };
}

/** Turn an API error into plain words. Server, database and stack details never reach the screen. */
export function plainContactError(raw: unknown, fallback = CONTACT_FALLBACK_ERROR): string {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text || text.length > 160) return fallback;
  if (/supabase|postgres|pgrst|row-level|jwt|stack|trace|violates|duplicate key|permission denied|[{}]|<html|\b[45]\d\d\b/i.test(text)) {
    return fallback;
  }
  return text;
}

export type SubmitContactOptions = {
  token?: string | null;
  fetchImpl?: typeof fetch;
  endpoint?: string;
  pageContext?: string;
};

export type SubmitContactResult = { ok: true } | { ok: false; error: string };

/** Validate and send one short contact message through the existing contact route. */
export async function submitContact(
  draft: ContactDraft,
  options: SubmitContactOptions = {},
): Promise<SubmitContactResult> {
  const errors = validateContact(draft);
  const firstError = errors.kind ?? errors.message ?? errors.email;
  if (firstError) return { ok: false, error: firstError };

  const fetchImpl = options.fetchImpl ?? fetch;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;

  try {
    const res = await fetchImpl(options.endpoint ?? apiUrl('/api/contact'), {
      method: 'POST',
      headers,
      body: JSON.stringify(buildContactPayload(draft, options.pageContext)),
    });
    const data = await res.json().catch(() => ({} as Record<string, unknown>));
    if (!res.ok) {
      return { ok: false, error: plainContactError((data as { error?: unknown })?.error) };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: CONTACT_FALLBACK_ERROR };
  }
}
