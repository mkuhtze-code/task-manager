'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth/AuthContext';
import {
  ANDROID_AUTH_RETURN_KEY,
  DOKKIT_APP_URL,
  buildOpenInDokkitHref,
  buildSessionHandoffHref,
  isAndroidBrowser,
} from '@/lib/android/openInApp';

/**
 * Chrome can keep the page after sign-in for a moment on a fresh install
 * while Android verifies the App Links. Give the person a direct way back
 * into the installed Dokkit app, with the session carried in the URL.
 */
export default function OpenInDokkitBanner() {
  const { session } = useAuth();
  const [target, setTarget] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const hasBridge =
      typeof (window as unknown as { DokkitShareFilesNative?: unknown }).DokkitShareFilesNative !==
      'undefined';
    if (!isAndroidBrowser(navigator.userAgent, hasBridge)) return;
    try {
      const stored = window.sessionStorage.getItem(ANDROID_AUTH_RETURN_KEY);
      if (stored) setTarget(stored);
    } catch {
      // Storage can be unavailable; no banner is better than a broken one.
    }
  }, []);

  if (!target || typeof window === 'undefined') return null;

  const appUrl = `${window.location.origin}/app`;
  const handoff = buildSessionHandoffHref(session, appUrl || DOKKIT_APP_URL);
  const href = handoff || buildOpenInDokkitHref(target, appUrl || DOKKIT_APP_URL);
  const signedIn = Boolean(session?.access_token);

  return (
    <aside className="open-in-dokkit" role="status" aria-live="polite">
      <p>
        {signedIn
          ? 'Signed in on the web. Open Dokkit to use the app.'
          : 'Open Dokkit to use the app on your phone.'}
      </p>
      <a
        className="btn btn-steel"
        href={href}
        onClick={() => {
          try {
            window.sessionStorage.removeItem(ANDROID_AUTH_RETURN_KEY);
          } catch {
            // Ignore storage failures; the link still opens the app.
          }
        }}
      >
        Open in Dokkit
      </a>
    </aside>
  );
}
