
'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabaseClient';
import AppHeader from '@/components/AppHeader';
import '../account.css';

export default function ChangePassword() {
  const router = useRouter();
  const [session, setSession] = useState<any>(null);
  const [hasPassword, setHasPassword] = useState(true);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      if (data.session) {
        const providers: string[] =
          (data.session.user.app_metadata?.providers as string[] | undefined) ||
          (data.session.user.identities || []).map((i: any) => i.provider);
        setHasPassword(providers.includes('email'));
      }
    });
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
      setError('New password must be at least 6 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    setLoading(true);

    if (hasPassword) {
      if (!currentPassword) {
        setError('Current password is required');
        setLoading(false);
        return;
      }
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: session.user.email,
        password: currentPassword,
      });
      if (signInError) {
        setError('Current password is incorrect');
        setLoading(false);
        return;
      }
    }

    const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
    if (updateError) {
      console.error('Could not update password', updateError);
      setError('Could not update your password. Check your current password and try again.');
      setLoading(false);
      return;
    }

    setMessage(
      hasPassword ? 'Saved. Password updated.' : 'Saved. Password set. You can now sign in with email and password too.'
    );
    setHasPassword(true);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setLoading(false);

    setTimeout(() => router.push('/account'), 1100);
  }

  if (!session) {
    return (
      <div className="app-shell account-portal account-security">
        <AppHeader title="Change Password" upHref="/account" upLabel="Account" />
        <p className="account-muted" style={{ marginTop: 20 }}>Sign in on the main page first.</p>
      </div>
    );
  }

  return (
    <div className="app-shell account-portal account-security">
      <AppHeader title={hasPassword ? 'Change Password' : 'Set a Password'} upHref="/account" upLabel="Account" />

      <header className="account-hero">
        <p className="account-hero__eyebrow">Security</p>
        <h1>{hasPassword ? 'Password' : 'Set a password'}</h1>
        <p className="account-hero__read">
          {hasPassword
            ? 'Use a password you do not use anywhere else. It protects every session on this account.'
            : 'Add a password so you can sign in with email as well as Google.'}
        </p>
        <div className="account-hero__meta">
          <span>{hasPassword ? 'Email and password' : 'Google sign-in'}</span>
          <span>{session.user.email}</span>
        </div>
      </header>

      <section className="account-card account-security-card" aria-labelledby="password-heading">
        <h2 className="account-card-heading" id="password-heading">
          {hasPassword ? 'Change your password' : 'Create a password'}
        </h2>
        {!hasPassword && (
          <p className="account-muted">
            You signed up with Google, so there's no password on this account yet. Set one below if
            you'd also like to be able to sign in with email and password.
          </p>
        )}
        <form onSubmit={handleSubmit} className="account-form">
          {hasPassword && (
            <label className="account-field">
              <span>Current password</span>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter current password"
                className="account-input"
                disabled={loading}
              />
            </label>
          )}

          <label className="account-field">
            <span>New password</span>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Enter new password"
              className="account-input"
              disabled={loading}
            />
          </label>

          <label className="account-field">
            <span>Confirm password</span>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm new password"
              className="account-input"
              disabled={loading}
            />
          </label>

          {error && <p className="account-error" role="alert">{error}</p>}
          {message && <p className="account-notice" role="status">{message}</p>}

          <button type="submit" className="btn btn-steel" disabled={loading}>
            {loading ? 'Saving…' : hasPassword ? 'Update Password' : 'Set Password'}
          </button>
        </form>
      </section>
    </div>
  );
}
