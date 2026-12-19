'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { authedGet, authedSend } from '@/lib/authedFetch';
import { useTodayAuth } from '@/hooks/useTodayAuth';
import type { FollowUpKind, WaitKind, WaitingOnResult, WaitingItem } from '@/lib/intelligence/waitingOn';

const KIND_LABELS: Record<WaitKind, string> = {
  quote: 'Quote',
  email: 'Email',
  team_task: 'Team task',
  meeting_ask: 'Meeting ask',
  other: 'Other',
};

const FOLLOW_UP_LABELS: Record<FollowUpKind, string> = {
  message: 'Message',
  email: 'Email draft',
  task: 'Task',
};

export default function WaitingPage() {
  const { session, authReady } = useTodayAuth({ returnPath: '/waiting' });
  const [data, setData] = useState<WaitingOnResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<WaitKind>('quote');
  const [waitingOn, setWaitingOn] = useState('');
  const [since, setSince] = useState('');
  const [followUpOn, setFollowUpOn] = useState('');
  const [followUpDefault, setFollowUpDefault] = useState<'' | FollowUpKind>('');
  const [note, setNote] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await authedGet<{ waitingOn?: WaitingOnResult; error?: string }>('/api/waits');
    if (!result.ok || !result.data.waitingOn) {
      setError(result.data.error || 'Could not read waits.');
      setLoading(false);
      return;
    }
    setData(result.data.waitingOn);
    setError(null);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!authReady) return;
    if (!session) {
      setLoading(false);
      return;
    }
    void load();
  }, [authReady, session, load]);

  async function addWait(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (!title.trim()) {
      setError('Say what is waiting.');
      return;
    }
    if (!waitingOn.trim()) {
      setError('Say who it waits on.');
      return;
    }
    setSaving(true);
    const result = await authedSend<{ error?: string; warnings?: string[] }>('/api/waits', 'POST', {
      title,
      kind,
      waitingOn,
      since: since || null,
      followUpOn: followUpOn || null,
      followUpDefault: followUpDefault || null,
      note: note || null,
    });
    setSaving(false);
    if (!result.ok) {
      setError(result.data.error || 'Could not save this wait.');
      return;
    }
    setTitle('');
    setWaitingOn('');
    setSince('');
    setFollowUpOn('');
    setFollowUpDefault('');
    setNote('');
    setNotice(
      result.data.warnings?.length
        ? result.data.warnings.join(' ')
        : 'Wait saved.',
    );
    await load();
  }

  async function markDone(item: WaitingItem) {
    if (!item.recorded) return;
    setBusyId(item.id);
    setError(null);
    const result = await authedSend<{ error?: string }>(`/api/waits/${encodeURIComponent(item.id)}`, 'PATCH', { resolved: true });
    setBusyId(null);
    if (!result.ok) {
      setError(result.data.error || 'Could not close this wait.');
      return;
    }
    await load();
  }

  async function recordQuoteOutcome(item: WaitingItem, outcome: 'accepted' | 'declined') {
    if (!item.recorded) return;
    setBusyId(item.id);
    setError(null);
    const result = await authedSend<{ error?: string }>(`/api/waits/${encodeURIComponent(item.id)}`, 'PATCH', { outcome, confirmed: true });
    setBusyId(null);
    if (!result.ok) {
      setError(result.data.error || 'Could not record the quote outcome.');
      return;
    }
    await load();
  }

  async function addTask(item: WaitingItem) {
    setBusyId(item.id);
    setError(null);
    const result = await authedSend<{ error?: string; task?: { id: string } }>(
      `/api/waits/${encodeURIComponent(item.id)}/confirm-follow-up`,
      'POST',
      { confirmed: true },
    );
    setBusyId(null);
    if (!result.ok) {
      setError(result.data.error || 'Could not add the follow-up task.');
      return;
    }
    setNotice('Follow-up task added.');
    await load();
  }

  async function copyDraft(item: WaitingItem) {
    if (!item.followUp) return;
    const text = item.followUp.kind === 'email'
      ? `Subject: ${item.followUp.subject}\n\n${item.followUp.body}`
      : item.followUp.kind === 'message'
        ? item.followUp.text
        : item.followUp.taskText;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId((current) => current === item.id ? null : current), 2000);
    } catch {
      setError('Could not copy the draft. Select the text and copy it.');
    }
  }

  return (
    <main style={{ maxWidth: 860, margin: '0 auto', padding: '24px 16px 64px' }}>
      <header style={{ marginBottom: 20 }}>
        <h1 style={{ fontSize: 28, margin: '0 0 6px' }}>Waiting on</h1>
        <p style={{ margin: 0, opacity: 0.8 }}>
          Real waits only. Each line says what is waiting, who it waits on, since when, and the next quiet step.
        </p>
      </header>

      {!authReady || loading ? <p>Loading waits…</p> : null}

      {authReady && !session ? <p>Sign in to see what is waiting.</p> : null}

      {error ? (
        <p role="alert" style={{ padding: '10px 12px', border: '1px solid #b91c1c', borderRadius: 8, marginBottom: 16 }}>
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" style={{ padding: '10px 12px', border: '1px solid #15803d', borderRadius: 8, marginBottom: 16 }}>
          {notice}
        </p>
      ) : null}

      {session && data ? (
        <>
          <section aria-label="Open waits" style={{ marginBottom: 28 }}>
            <p style={{ fontWeight: 600, margin: '0 0 12px' }}>{data.line}</p>
            {data.items.length === 0 ? (
              <p style={{ margin: 0, opacity: 0.8 }}>Nothing is waiting on anyone.</p>
            ) : (
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 12 }}>
                {data.items.map((item) => (
                  <li key={item.id} style={{ border: '1px solid rgba(127,127,127,0.35)', borderRadius: 10, padding: 14 }}>
                    <p style={{ margin: '0 0 6px', fontWeight: 600 }}>{item.line}</p>
                    {item.note ? <p style={{ margin: '0 0 6px', opacity: 0.8 }}>{item.note}</p> : null}
                    {item.followUp ? (
                      <div style={{ marginTop: 10, padding: 10, borderRadius: 8, background: 'rgba(127,127,127,0.1)' }}>
                        <strong>{item.followUp.label}</strong>
                        {item.followUp.kind === 'email' ? (
                          <>
                            <p style={{ margin: '6px 0 4px' }}>Subject: {item.followUp.subject}</p>
                            <pre style={{ whiteSpace: 'pre-wrap', margin: '0 0 8px', fontFamily: 'inherit' }}>{item.followUp.body}</pre>
                          </>
                        ) : item.followUp.kind === 'message' ? (
                          <p style={{ margin: '6px 0 8px' }}>{item.followUp.text}</p>
                        ) : (
                          <p style={{ margin: '6px 0 8px' }}>{item.followUp.taskText}</p>
                        )}
                        <p style={{ margin: '0 0 8px', fontSize: 13, opacity: 0.8 }}>
                          Nothing is sent or created until you confirm.
                        </p>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          {item.followUp.kind === 'task' ? (
                            <button type="button" onClick={() => void addTask(item)} disabled={busyId === item.id}>
                              {busyId === item.id ? 'Adding…' : 'Add task'}
                            </button>
                          ) : (
                            <button type="button" onClick={() => void copyDraft(item)}>
                              {copiedId === item.id ? 'Copied' : 'Copy draft'}
                            </button>
                          )}
                        </div>
                      </div>
                    ) : null}
                    <div style={{ marginTop: 10, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                      {item.recorded ? (
                        <button type="button" onClick={() => void markDone(item)} disabled={busyId === item.id}>
                          {busyId === item.id ? 'Saving…' : 'Mark done'}
                        </button>
                      ) : (
                        <span style={{ fontSize: 13, opacity: 0.8 }}>
                          From team work. It closes when the work is done.
                        </span>
                      )}
                      {item.recorded && item.kind === 'quote' ? (
                        <>
                          <button type="button" onClick={() => void recordQuoteOutcome(item, 'accepted')} disabled={busyId === item.id}>
                            Quote accepted
                          </button>
                          <button type="button" onClick={() => void recordQuoteOutcome(item, 'declined')} disabled={busyId === item.id}>
                            Quote declined
                          </button>
                        </>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {data.closed.length > 0 ? (
            <section aria-label="Closed waits" style={{ marginBottom: 28 }}>
              <h2 style={{ fontSize: 20, margin: '0 0 10px' }}>Closed from real evidence</h2>
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }}>
                {data.closed.map((item) => (
                  <li key={item.id} style={{ border: '1px solid rgba(127,127,127,0.25)', borderRadius: 8, padding: 10, opacity: 0.9 }}>
                    {item.line}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section aria-label="Record a wait" style={{ border: '1px solid rgba(127,127,127,0.35)', borderRadius: 10, padding: 16 }}>
            <h2 style={{ fontSize: 20, margin: '0 0 4px' }}>Record a wait</h2>
            <p style={{ margin: '0 0 14px', opacity: 0.8 }}>
              Use this when the data does not hold the wait yet. Leave a date blank if there is none.
            </p>
            <form onSubmit={(event) => void addWait(event)} style={{ display: 'grid', gap: 12 }}>
              <label style={{ display: 'grid', gap: 4 }}>
                What is waiting
                <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} placeholder="Quote for Henderson" required />
              </label>
              <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
                <label style={{ display: 'grid', gap: 4 }}>
                  Type
                  <select value={kind} onChange={(event) => setKind(event.target.value as WaitKind)}>
                    {Object.entries(KIND_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <label style={{ display: 'grid', gap: 4 }}>
                  Waiting on
                  <input value={waitingOn} onChange={(event) => setWaitingOn(event.target.value)} maxLength={200} placeholder="Client name or team member" required />
                </label>
              </div>
              <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
                <label style={{ display: 'grid', gap: 4 }}>
                  Since (optional)
                  <input type="date" value={since} onChange={(event) => setSince(event.target.value)} />
                </label>
                <label style={{ display: 'grid', gap: 4 }}>
                  Follow-up date (optional)
                  <input type="date" value={followUpOn} onChange={(event) => setFollowUpOn(event.target.value)} />
                </label>
                <label style={{ display: 'grid', gap: 4 }}>
                  Follow-up as
                  <select value={followUpDefault} onChange={(event) => setFollowUpDefault(event.target.value as '' | FollowUpKind)}>
                    <option value="">Automatic by type</option>
                    {Object.entries(FOLLOW_UP_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
              </div>
              <p style={{ margin: 0, fontSize: 13, opacity: 0.8 }}>
                With no follow-up date, no follow-up is suggested. No time limit is guessed.
              </p>
              <label style={{ display: 'grid', gap: 4 }}>
                Note (optional)
                <textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={1000} rows={2} />
              </label>
              <div>
                <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save wait'}</button>
              </div>
            </form>
          </section>
        </>
      ) : null}
    </main>
  );
}
