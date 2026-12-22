'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabaseClient';
import '@/components/auth.css';

export default function ResetPassword() {
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const [ready, setReady] = useState(false);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    async function handleRecoveryLink() {
      // Supabase's client auto-detects the older hash-based recovery link
      // format, but the newer ?code= (PKCE) format needs an explicit
      // exchange — same failure mode that broke Google sign-in elsewhere
      // in this app, so hardening this page against it too.
      const params = new URLSearchParams(window.location.search);
      const code = params.get('code');
      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) {
          console.error('Recovery code exchange error:', error);
        }
        window.history.replaceState({}, '', window.location.pathname);
      }
    }

    handleRecoveryLink();

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' || session) {
        setReady(true);
        setChecking(false);
      }
    });

    supabase.auth.getSession().then(({ data }) => {
      if (data.session) setReady(true);
      setChecking(false);
    });

    return () => listener.subscription.unsubscribe();
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setMessage('');

    if (!newPassword) {
      setError('New password is required');
      return;
    }
    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    setLoading(true);
    const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
    setLoading(false);

    if (updateError) {
      console.error('Password update failed:', updateError);
      const detail = `${updateError.code ?? ''} ${updateError.message ?? ''}`;
      setError(
        /weak_password|too weak|password should be|known to be|easy to guess/i.test(detail)
          ? 'Password is too weak. Use a longer password with letters and numbers.'
          : 'Could not update your password. Check your connection and try again.'
      );
      return;
    }

    setMessage('Password updated — taking you to sign in…');
    setTimeout(() => router.push('/'), 1200);
  }

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <div className="auth-eyebrow">Dokkit</div>
        <h1 className="auth-title">Reset your password</h1>

        {checking ? (
          <p className="auth-sub">Checking your reset link…</p>
        ) : !ready ? (
          <>
            <p className="auth-sub">
              This reset link is invalid or has expired. Request a new one from the sign-in page.
            </p>
            <button className="btn btn-ghost" onClick={() => router.push('/')}>
              Back to sign in
            </button>
          </>
        ) : (
          <form onSubmit={handleSubmit} className="auth-form">
            <label className="auth-field">
              <span>New password</span>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New password"
                disabled={loading}
              />
            </label>
            <label className="auth-field">
              <span>Confirm new password</span>
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Confirm new password"
                disabled={loading}
              />
            </label>
            {error && <p className="auth-error" role="alert">{error}</p>}
            {message && <p className="auth-sent" role="status">{message}</p>}
            <button type="submit" className="btn btn-steel" disabled={loading}>
              {loading ? 'Saving…' : 'Set new password'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
