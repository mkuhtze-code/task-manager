'use client';

import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabaseClient';
import { apiUrl } from '@/lib/authedFetch';
import AppHeader from '@/components/AppHeader';
import './contact.css';

type Reply = {
  id: string;
  feedback_id: string;
  author_type: 'user' | 'admin';
  author_id: string | null;
  message: string;
  created_at: string;
};

type ContactItem = {
  id: string;
  message: string;
  page_context: string | null;
  created_at: string;
  user_last_read_at: string | null;
};

function formatContactTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
}

function plainError(raw: unknown, fallback: string): string {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) return fallback;
  if (/supabase|postgres|pgrst|row-level|jwt|stack|trace|violates|duplicate key|permission denied|\{|\}|<html/i.test(text)) return fallback;
  return text;
}

function hasUnreadAdminReply(item: ContactItem, replies: Reply[]): boolean {
  const lastRead = item.user_last_read_at
    ? new Date(item.user_last_read_at).getTime()
    : 0;
  return replies.some(
    (r) =>
      r.author_type === 'admin' && new Date(r.created_at).getTime() > lastRead
  );
}

export default function ContactPage() {
  const [session, setSession] = useState<Awaited<
    ReturnType<typeof supabase.auth.getSession>
  >['data']['session']>(null);
  const [fromPage, setFromPage] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('General');
  const [message, setMessage] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  const [threads, setThreads] = useState<ContactItem[]>([]);
  const [repliesById, setRepliesById] = useState<Record<string, Reply[]>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState<Record<string, string>>({});
  const [replySending, setReplySending] = useState<Record<string, boolean>>(
    {}
  );
  const [replyErrors, setReplyErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      if (data.session?.user?.email) setEmail(data.session.user.email);
    });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    setFromPage(params.get('from'));
  }, []);

  useEffect(() => {
    if (session) loadThreads();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  async function loadThreads() {
    if (!session) return;
    const { data: items } = await supabase
      .from('feedback')
      .select('id, message, page_context, created_at, user_last_read_at')
      .eq('user_id', session.user.id)
      .order('created_at', { ascending: false });

    setThreads(items || []);

    if (items && items.length > 0) {
      const ids = items.map((i) => i.id);
      const { data: replies } = await supabase
        .from('feedback_replies')
        .select('*')
        .in('feedback_id', ids)
        .order('created_at', { ascending: true });

      const grouped: Record<string, Reply[]> = {};
      for (const r of replies || []) {
        if (!grouped[r.feedback_id]) grouped[r.feedback_id] = [];
        grouped[r.feedback_id].push(r as Reply);
      }
      setRepliesById(grouped);
    }
  }

  async function openThread(id: string) {
    setExpandedId((prev) => (prev === id ? null : id));
    const item = threads.find((f) => f.id === id);
    const replies = repliesById[id] || [];
    if (!item || !session) return;
    if (hasUnreadAdminReply(item, replies)) {
      const now = new Date().toISOString();
      await supabase
        .from('feedback')
        .update({ user_last_read_at: now })
        .eq('id', id);
      setThreads((prev) =>
        prev.map((f) => (f.id === id ? { ...f, user_last_read_at: now } : f))
      );
    }
  }

  async function sendReply(feedbackId: string) {
    const text = (replyDraft[feedbackId] || '').trim();
    if (!text || !session) return;
    setReplySending((prev) => ({ ...prev, [feedbackId]: true }));
    setReplyErrors((prev) => ({ ...prev, [feedbackId]: '' }));
    const { data, error: replyError } = await supabase
      .from('feedback_replies')
      .insert({
        feedback_id: feedbackId,
        author_type: 'user',
        author_id: session.user.id,
        message: text,
      })
      .select('*')
      .single();
    setReplySending((prev) => ({ ...prev, [feedbackId]: false }));
    if (replyError || !data) {
      console.error('[contact] reply failed', replyError?.message);
      setReplyErrors((prev) => ({ ...prev, [feedbackId]: 'Could not send your reply. Try again.' }));
      return;
    }
    setRepliesById((prev) => ({
      ...prev,
      [feedbackId]: [...(prev[feedbackId] || []), data as Reply],
    }));
    setReplyDraft((prev) => ({ ...prev, [feedbackId]: '' }));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    const trimmed = message.trim();
    if (trimmed.length < 3) {
      setError('Please write a short message.');
      return;
    }
    if (!session && !anonymous && !email.includes('@')) {
      setError('Add an email so we can reply, or submit anonymously.');
      return;
    }

    setLoading(true);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (session?.access_token) {
        headers.Authorization = `Bearer ${session.access_token}`;
      }

      const res = await fetch(apiUrl('/api/contact'), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          message: trimmed,
          subject,
          name: name || undefined,
          email: email || undefined,
          anonymous,
          pageContext: fromPage,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(plainError(data.error, 'Could not send your message. Try again, or email support@dokkit.space.'));
        setLoading(false);
        return;
      }
      setSent(true);
      setMessage('');
      if (session && !anonymous) loadThreads();
      setTimeout(() => setSent(false), 4000);
    } catch {
      setError('Could not send your message. Try again, or email support@dokkit.space.');
    }
    setLoading(false);
  }

  return (
    <div className="app-shell contact-page">
      <AppHeader title="Contact us" utilityDoneHref="/" />

      <header className="contact-hero">
        <p className="contact-hero__eyebrow">Dokkit · Support</p>
        <h1>Tell us what happened.</h1>
        <p className="contact-hero__read">
          Questions, billing help, or something that isn’t working — write here
          and we’ll get back to you. You can also email{' '}
          <a href="mailto:support@dokkit.space">support@dokkit.space</a>.
        </p>
        <div className="contact-hero__meta">
          <span>One thread per question</span>
          <span>Replies by email</span>
        </div>
      </header>

      <div className="contact-grid">
        <section className="contact-panel" aria-labelledby="contact-composer-title">
          <div className="contact-panel__head">
            <h2 className="contact-panel__title" id="contact-composer-title">
              New message
            </h2>
            <p className="contact-panel__note" role={loading ? 'status' : undefined}>{loading ? 'Sending…' : 'Compose'}</p>
          </div>

          {sent ? (
            <p className="contact-sent" role="status">
              Message sent. We’ll reply by email when we can.
            </p>
          ) : (
            <form onSubmit={handleSubmit} className="contact-form">
              <label className="contact-field">
                <span>Topic</span>
                <select
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  disabled={loading}
                  className="contact-input"
                >
                  <option value="General">General</option>
                  <option value="Billing">Billing</option>
                  <option value="Technical">Something isn’t working</option>
                  <option value="Account">Account</option>
                  <option value="Other">Other</option>
                </select>
              </label>

              {!session && (
                <>
                  <label className="contact-field">
                    <span>Name <small>(optional)</small></span>
                    <input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      disabled={loading || anonymous}
                      className="contact-input"
                    />
                  </label>
                  <label className="contact-field">
                    <span>
                      Email {!anonymous ? <small>(so we can reply)</small> : null}
                    </span>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      disabled={loading || anonymous}
                      className="contact-input"
                    />
                  </label>
                </>
              )}

              <label className="contact-field">
                <span>Message</span>
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="How can we help?"
                  rows={5}
                  className="contact-input feedback-textarea"
                  disabled={loading}
                />
              </label>

              <label className="contact-anon feedback-anon-row">
                <input
                  type="checkbox"
                  className="motion-checkbox"
                  checked={anonymous}
                  onChange={(e) => setAnonymous(e.target.checked)}
                  disabled={loading}
                />
                <span>Send anonymously (we may not be able to reply)</span>
              </label>

              {error ? (
                <p className="contact-error" role="alert">{error}</p>
              ) : null}

              <div className="contact-form__actions">
                <button type="submit" className="btn btn-steel" disabled={loading}>
                  {loading ? 'Sending…' : 'Send message'}
                </button>
              </div>
            </form>
          )}
        </section>

        {session && threads.length > 0 && (
          <section
            className="contact-panel contact-panel--threads"
            aria-labelledby="contact-threads-title"
          >
            <div className="contact-panel__head">
              <h2 className="contact-panel__title" id="contact-threads-title">
                Your messages
              </h2>
              <p className="contact-panel__note">{threads.length} total</p>
            </div>
            <ul className="contact-threads">
              {threads.map((item) => {
                const replies = repliesById[item.id] || [];
                const unread = hasUnreadAdminReply(item, replies);
                const open = expandedId === item.id;
                return (
                  <li key={item.id} className="contact-thread">
                    <button
                      type="button"
                      onClick={() => openThread(item.id)}
                      className="contact-thread__summary"
                      aria-expanded={open}
                    >
                      <span
                        className="contact-thread__message"
                        data-unread={unread ? 'true' : undefined}
                      >
                        {item.message.slice(0, 120)}
                        {item.message.length > 120 ? '…' : ''}
                      </span>
                      <span className="contact-thread__meta">
                        {formatContactTime(item.created_at)}
                        {unread ? (
                          <span className="contact-thread__unread">Reply</span>
                        ) : null}
                        <span className="contact-thread__toggle" aria-hidden="true">
                          {open ? 'Hide' : 'Open'}
                          <span className="contact-thread__chevron">▾</span>
                        </span>
                      </span>
                    </button>
                    {open && (
                      <div className="contact-thread__body">
                        {replies.map((r) => (
                          <div
                            key={r.id}
                            className="contact-reply"
                            data-author={r.author_type}
                          >
                            <strong>
                              {r.author_type === 'admin' ? 'Dokkit' : 'You'}
                            </strong>
                            <p>{r.message}</p>
                          </div>
                        ))}
                        <div className="contact-thread__composer">
                          <label className="contact-field contact-reply-field">
                            <span>Reply</span>
                            <textarea
                              value={replyDraft[item.id] || ''}
                              onChange={(e) =>
                                setReplyDraft((prev) => ({
                                  ...prev,
                                  [item.id]: e.target.value,
                                }))
                              }
                              rows={2}
                              placeholder="Write a reply…"
                              className="contact-input feedback-textarea"
                            />
                          </label>
                          <button
                            type="button"
                            className="btn btn-ghost"
                            disabled={replySending[item.id]}
                            onClick={() => sendReply(item.id)}
                          >
                            {replySending[item.id] ? 'Sending…' : 'Reply'}
                          </button>
                          {replyErrors[item.id] ? <p className="contact-error" role="alert">{replyErrors[item.id]}</p> : null}
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>

      {!session && (
        <p className="contact-signin">
          <Link href="/" className="contact-signin__link">
            Sign in
          </Link>{' '}
          to see past messages in the app.
        </p>
      )}
    </div>
  );
}
