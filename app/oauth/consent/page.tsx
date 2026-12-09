'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from '@/lib/auth/AuthContext';
import '@/components/auth.css';

type AuthorizationDetails = {
  authorization_id?: string;
  client?: { name?: string; uri?: string; logo_uri?: string };
  redirect_uri?: string;
  scope?: string;
  redirect_url?: string;
};

type OAuthClient = {
  getAuthorizationDetails: (id: string) => Promise<{ data: AuthorizationDetails; error: { message: string } | null }>;
  approveAuthorization: (id: string) => Promise<{ data: { redirect_url: string }; error: { message: string } | null }>;
  denyAuthorization: (id: string) => Promise<{ data: { redirect_url: string }; error: { message: string } | null }>;
};

const oauth = (supabase.auth as unknown as { oauth: OAuthClient }).oauth;

export default function OAuthConsentPage() {
  const router = useRouter();
  const { session, authReady } = useAuth();
  const [authorizationId, setAuthorizationId] = useState('');
  const [details, setDetails] = useState<AuthorizationDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('authorization_id') || '';
    setAuthorizationId(id);
    if (!id) {
      setError('This authorization request is missing its identifier. Return to Claude and try again.');
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady || !authorizationId) return;
    if (!session) {
      const returnTo = (window.location.pathname.startsWith('/app/') ? window.location.pathname.slice(4) : window.location.pathname) + window.location.search;
      window.sessionStorage.setItem('dokkit-oauth-return', returnTo);
      router.replace('/');
      return;
    }
    let cancelled = false;
    setLoading(true);
    oauth.getAuthorizationDetails(authorizationId).then(({ data, error: requestError }) => {
      if (cancelled) return;
      if (requestError) setError(requestError.message || 'Could not load the authorization request.');
      else if (data && data.redirect_url) window.location.assign(data.redirect_url);
      else setDetails(data);
      setLoading(false);
    }).catch(() => {
      if (!cancelled) {
        setError('Could not load the authorization request. Return to Claude and try again.');
        setLoading(false);
      }
    });
    return () => { cancelled = true; };
  }, [authReady, authorizationId, session, router]);

  async function decide(decision: 'approve' | 'deny') {
    if (!authorizationId || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = decision === 'approve'
        ? await oauth.approveAuthorization(authorizationId)
        : await oauth.denyAuthorization(authorizationId);
      if (result.error) {
        setError(result.error.message || 'Dokkit could not complete this authorization.');
        setBusy(false);
        return;
      }
      window.location.assign(result.data.redirect_url);
    } catch {
      setError('Dokkit could not complete this authorization. Please retry from Claude.');
      setBusy(false);
    }
  }

  return (
    <main className="auth-shell oauth-shell">
      <div className="auth-card auth-card--wide">
        <p className="auth-eyebrow">DOKKIT · CONNECTED ACCESS</p>
        <h1 className="auth-title">Connect an assistant to Dokkit</h1>
        {loading ? <p className="auth-sub">Checking the authorization request…</p> : null}
        {error ? <p role="alert" className="auth-error">{error}</p> : null}
        {details ? (
          <section className="oauth-details">
            <p className="auth-sub">
              <strong>{details.client?.name || 'An external assistant'}</strong> is requesting access to your Dokkit operational workspace.
            </p>
            {details.client?.uri ? <p className="oauth-publisher">Publisher: {details.client.uri}</p> : null}
            <h2 className="oauth-heading">Current MCP capabilities</h2>
            <ul className="oauth-list">
              <li>Read Today, including commitments, open tasks, capacity and job summaries.</li>
              <li>Read your Jobs, Meetings and Travel records, including associated job and stop details.</li>
              <li>Create and update tasks through Dokkit Capture after you explicitly confirm the exact changes in conversation with Claude.</li>
              <li>Inspect and organise incoming email proposals; email-originated work still requires your approval inside Dokkit.</li>
            </ul>
            <h2 className="oauth-heading">Access restrictions</h2>
            <p className="oauth-body">Claude has no MCP tools for account or profile management, authentication, security, preferences, notifications, billing, entitlements, or connection administration. It cannot change its own access or call Dokkit's general database or storage APIs.</p>
            <p className="oauth-note">The current MCP release can read all four surfaces and create/update tasks through the Capture engine after explicit conversational confirmation. Direct job, meeting and travel mutations are not enabled yet. Email-originated proposals still require owner approval in Dokkit Incoming. We are keeping this consent description aligned with the tools that are actually deployed. You can revoke this connection from Dokkit's Claude & MCP connection settings.</p>
            <div className="oauth-actions">
              <button type="button" className="btn btn-steel" disabled={busy} onClick={() => void decide('approve')}>{busy ? 'Working…' : 'Approve connection'}</button>
              <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void decide('deny')}>Deny</button>
            </div>
          </section>
        ) : null}
        {!loading && !error && !details ? <p className="auth-sub">No pending authorization request was found.</p> : null}
      </div>
    </main>
  );
}
