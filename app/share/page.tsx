'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { authedFetch } from '@/lib/authedFetch';

function clean(value: string | null, max: number): string {
  return (value ?? '').trim().slice(0, max);
}

/**
 * PWA Web Share Target landing page. A shared record enters the same
 * authenticated Capture stage as email and Android, then waits in Incoming.
 */
export default function SharePage() {
  const [status, setStatus] = useState<'saving' | 'saved' | 'error'>('saving');
  const [message, setMessage] = useState('Saving shared item for review…');
  const requestId = useRef(`share-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
  const submitted = useRef(false);

  async function submit() {
    const params = new URLSearchParams(window.location.search);
    const title = clean(params.get('title'), 500);
    const text = clean(params.get('text'), 20000);
    const url = clean(params.get('url'), 2000);
    const attachment = clean(params.get('attachment'), 500);
    if (!title && !text && !url && !attachment) {
      setStatus('error');
      setMessage('There was nothing to capture in that share.');
      return;
    }
    setStatus('saving');
    setMessage('Saving shared item for review…');
    try {
      const result = await authedFetch('/api/capture/stage', {
        source: 'shared_record',
        title,
        text,
        url,
        attachmentReference: attachment || undefined,
        requestId: requestId.current,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      if (result?.saved) {
        setStatus('saved');
        setMessage(result.duplicate ? 'This shared item is already waiting in Incoming.' : 'Saved to Incoming. Review and add it when ready.');
      } else {
        setStatus('error');
        setMessage(result?.error || 'Could not save this share. Sign in, then try again.');
      }
    } catch {
      setStatus('error');
      setMessage('Could not reach Dokkit. Your share text is still here; try again.');
    }
  }

  useEffect(() => {
    if (submitted.current) return;
    submitted.current = true;
    void submit();
    // Only run for the initial share landing query.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <main className="incoming-page" style={{ maxWidth: 640, margin: '0 auto', padding: 24 }}>
      <span className="incoming-page__eyebrow">DOKKIT · SHARED RECORD</span>
      <h1>Shared to Dokkit</h1>
      <p role="status">{message}</p>
      {status === 'error' ? (
        <button type="button" className="btn btn-steel" onClick={() => void submit()}>Try again</button>
      ) : null}
      {status === 'saved' ? (
        <p><Link href="/incoming" className="btn btn-steel">Open Incoming to review</Link></p>
      ) : null}
      <p><Link href="/">Back to Today</Link></p>
    </main>
  );
}
