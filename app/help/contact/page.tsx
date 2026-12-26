'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import AppHeader from '@/components/AppHeader';
import HelpTabs from '@/components/help/HelpTabs';
import { supabase } from '@/lib/supabaseClient';
import {
  CONTACT_KINDS,
  CONTACT_MESSAGE_MAX,
  submitContact,
  validateContact,
  type ContactKind,
} from '@/lib/help/contact';

export default function HelpContactPage() {
  const [kind, setKind] = useState<ContactKind>('feedback');
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [accountEmail, setAccountEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<'kind' | 'message' | 'email', string>>>({});
  const [sent, setSent] = useState(false);

  useEffect(() => {
    supabase.auth
      .getSession()
      .then(({ data }) => {
        const userEmail = data.session?.user?.email ?? '';
        if (userEmail) setAccountEmail(userEmail);
      })
      .catch(() => undefined);
  }, []);

  const activeKind = CONTACT_KINDS.find((item) => item.value === kind) ?? CONTACT_KINDS[0];

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const draft = { kind, message, email };
    const errors = validateContact(draft);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setLoading(true);
    let token: string | null = null;
    try {
      const { data } = await supabase.auth.getSession();
      token = data.session?.access_token ?? null;
    } catch {
      token = null;
    }
    const result = await submitContact(draft, { token });
    setLoading(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSent(true);
    setMessage('');
    setEmail('');
  }

  return (
    <div className="app-shell help-page">
      <AppHeader title="Help" utilityDoneHref="/" utilityDoneLabel="Close" />
      <HelpTabs />

      <header className="help-hero">
        <p className="help-hero__kicker">Contact</p>
        <h1 className="help-hero__title">Tell us what happened.</h1>
        <p className="help-hero__read">
          Feedback, a bug or an idea goes straight to the support inbox. You can also email{' '}
          <a href="mailto:support@dokkit.space" className="help-inline-link">
            support@dokkit.space
          </a>
          .
        </p>
      </header>

      <section className="help-panel help-contact" aria-labelledby="help-contact-title">
        <h2 className="help-panel__title" id="help-contact-title">
          Send a message
        </h2>

        {sent ? (
          <div className="help-contact__sent" role="status">
            <p className="help-contact__sent-title">
              <span aria-hidden="true">✓</span> Message sent
            </p>
            <p className="help-contact__sent-text">
              It reached the support inbox. We reply by email when we can.
            </p>
            <div className="help-contact__sent-actions">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  setSent(false);
                  setKind('feedback');
                  setMessage('');
                  setEmail('');
                  setFieldErrors({});
                  setError('');
                }}
              >
                Send another
              </button>
              <Link href="/help" className="btn btn-ghost">
                Back to tutorials
              </Link>
            </div>
          </div>
        ) : (
          <form className="help-contact__form" onSubmit={handleSubmit} noValidate>
            <fieldset className="help-contact__kind">
              <legend className="help-contact__label">What is this about?</legend>
              <div className="help-contact__kind-list">
                {CONTACT_KINDS.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    className={`help-contact__kind-btn${kind === item.value ? ' is-active' : ''}`}
                    aria-pressed={kind === item.value}
                    disabled={loading}
                    onClick={() => {
                      setKind(item.value);
                      setFieldErrors((current) => ({ ...current, kind: undefined }));
                    }}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <p className="help-contact__hint">{activeKind.hint}</p>
              {fieldErrors.kind ? (
                <p className="help-contact__field-error" role="alert">
                  {fieldErrors.kind}
                </p>
              ) : null}
            </fieldset>

            <label className="help-contact__field" htmlFor="help-contact-message">
              <span className="help-contact__label">Message</span>
              <textarea
                id="help-contact-message"
                className="help-contact__input"
                rows={5}
                maxLength={CONTACT_MESSAGE_MAX}
                value={message}
                onChange={(e) => {
                  setMessage(e.target.value);
                  if (fieldErrors.message) {
                    setFieldErrors((current) => ({ ...current, message: undefined }));
                  }
                }}
                placeholder="Tell us what you were doing, what happened and what you expected."
                disabled={loading}
                aria-invalid={fieldErrors.message ? 'true' : undefined}
                aria-describedby={fieldErrors.message ? 'help-contact-message-error' : undefined}
              />
              {fieldErrors.message ? (
                <span className="help-contact__field-error" id="help-contact-message-error" role="alert">
                  {fieldErrors.message}
                </span>
              ) : null}
            </label>

            <label className="help-contact__field" htmlFor="help-contact-email">
              <span className="help-contact__label">
                Email <small>(optional)</small>
              </span>
              <input
                id="help-contact-email"
                className="help-contact__input"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (fieldErrors.email) {
                    setFieldErrors((current) => ({ ...current, email: undefined }));
                  }
                }}
                placeholder={accountEmail || 'name@example.co.nz'}
                disabled={loading}
                aria-invalid={fieldErrors.email ? 'true' : undefined}
                aria-describedby={
                  fieldErrors.email ? 'help-contact-email-error' : 'help-contact-email-note'
                }
              />
              <span className="help-contact__note" id="help-contact-email-note">
                {accountEmail
                  ? 'Leave blank to reply to the email on your account. Never include passwords or keys.'
                  : 'Add an email so we can reply. Never include passwords or keys.'}
              </span>
              {fieldErrors.email ? (
                <span className="help-contact__field-error" id="help-contact-email-error" role="alert">
                  {fieldErrors.email}
                </span>
              ) : null}
            </label>

            {error ? (
              <p className="help-contact__error" role="alert">
                {error}
              </p>
            ) : null}

            <div className="help-contact__actions">
              <button type="submit" className="btn btn-steel" disabled={loading}>
                {loading ? 'Sending…' : 'Send message'}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
