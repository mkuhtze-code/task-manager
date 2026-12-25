'use client';

import { useState } from 'react';
import { apiUrl } from '@/lib/authedFetch';

export default function RequestAccessForm() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [optIn, setOptIn] = useState(true);
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setStatus('sending');
    setError('');
    try {
      const res = await fetch(apiUrl('/api/request-access'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, marketingOptIn: optIn }),
      });
      const data = await res.json();
      if (!res.ok) {
        console.error('Request access failed', data);
        setError('Could not send your request. Check your name and email, then try again.');
        setStatus('error');
        return;
      }
      setStatus('sent');
    } catch {
      setError('Could not send your request. Check your connection and try again.');
      setStatus('error');
    }
  }

  if (status === 'sent') {
    const firstName = name.trim().split(' ')[0] || 'there';
    return <div className="w-form-sent" role="status">Thanks, {firstName} — you're on the list.</div>;
  }

  return (
    <form className="w-request-form" onSubmit={handleSubmit}>
      <div className="w-form-row">
        <label className="w-form-field">
          <span>Your name</span>
          <input
            type="text"
            placeholder="Your name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            disabled={status === 'sending'}
          />
        </label>
        <label className="w-form-field">
          <span>Email</span>
          <input
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            disabled={status === 'sending'}
          />
        </label>
      </div>
      <label className="w-form-checkbox">
        <input
          type="checkbox"
          className="motion-checkbox"
          checked={optIn}
          onChange={(e) => setOptIn(e.target.checked)}
          disabled={status === 'sending'}
        />
        <span>Send me occasional updates about Dokkit</span>
      </label>
      {error && <p className="w-form-error" role="alert">{error}</p>}
      <button type="submit" className="w-btn w-btn-primary" disabled={status === 'sending'} style={{ width: '100%' }}>
        {status === 'sending' ? 'Sending…' : 'Request access'}
      </button>
    </form>
  );
}
