'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { apiUrl } from '@/lib/authedFetch';
import { ShimmerText } from '@/lib/ui/motion';
import {
  describeEnableFailure,
  detectPushState,
  disablePushNotifications,
  enablePushNotifications,
  isAndroidShell,
  type PushUiState,
} from '@/lib/notifications/webPush';

type StatusKind = 'info' | 'error';

/**
 * Enable / turn off / test notification controls for Preferences.
 *
 * Status stays directly under the buttons so a phone user sees the result of
 * a tap without scrolling. One status element only, shared by all actions.
 */
export default function NotificationActions() {
  const [state, setState] = useState<PushUiState>('loading');
  const [status, setStatus] = useState<{ kind: StatusKind; text: string } | null>(null);
  const [busy, setBusy] = useState<'enable' | 'disable' | 'test' | null>(null);

  useEffect(() => {
    let cancelled = false;
    void detectPushState().then((next) => {
      if (cancelled) return;
      setState(next);
      if (next === 'android-shell') {
        setStatus({
          kind: 'info',
          text: describeEnableFailure({ ok: false, reason: 'android-shell' }),
        });
      } else if (next === 'unsupported') {
        setStatus({
          kind: 'info',
          text: describeEnableFailure({ ok: false, reason: 'unsupported' }),
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleEnable() {
    if (busy) return;
    setBusy('enable');
    setStatus({ kind: 'info', text: 'Requesting permission…' });
    const result = await enablePushNotifications();
    setBusy(null);
    if (result.ok) {
      setState('on');
      setStatus({ kind: 'info', text: 'Notifications on. This device is registered.' });
      return;
    }
    if (result.reason === 'denied' || result.reason === 'dismissed') setState('off');
    else if (result.reason === 'unsupported' || result.reason === 'android-shell') setState(result.reason);
    setStatus({
      kind: 'error',
      text: describeEnableFailure(result, { inAndroidShell: isAndroidShell() }),
    });
  }

  async function handleDisable() {
    if (busy) return;
    setBusy('disable');
    setStatus({ kind: 'info', text: 'Turning off notifications…' });
    const result = await disablePushNotifications();
    setBusy(null);
    setState('off');
    setStatus({
      kind: result.ok ? 'info' : 'error',
      text: result.ok
        ? 'Notifications off. This device is no longer registered. To block them fully, turn off notifications for this site in browser settings.'
        : `Notifications off on this device, but the server did not remove the old registration${result.detail ? `: ${result.detail}` : '.'}`,
    });
  }

  async function handleSendTest() {
    if (busy) return;
    setBusy('test');
    setStatus({ kind: 'info', text: 'Sending test notification...' });
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      const res = await fetch(apiUrl('/api/send-test-notification'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({}),
      });
      let json: any = null;
      try {
        json = await res.json();
      } catch {
        json = null;
      }
      if (res.ok) {
        setStatus({ kind: 'info', text: 'Test notification sent. Check your phone.' });
      } else {
        const detail =
          typeof json?.error === 'string' && json.error.trim()
            ? json.error.trim()
            : `The server could not send the test notification (error ${res.status}). Try again.`;
        setStatus({ kind: 'error', text: detail });
      }
    } catch {
      setStatus({
        kind: 'error',
        text: 'Couldn’t send the test notification. Check your connection and try again.',
      });
    }
    setBusy(null);
  }

  const on = state === 'on';

  return (
    <>
      <div className="settings-row">
        {on ? (
          <>
            <span className="prefs-notif-on" role="status">
              Notifications on
            </span>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => void handleDisable()}
              disabled={busy !== null}
            >
              {busy === 'disable' ? <ShimmerText>Turning off…</ShimmerText> : 'Turn off notifications'}
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn btn-steel ux-button ux-button--primary"
            onClick={() => void handleEnable()}
            disabled={busy !== null}
            aria-pressed={false}
          >
            {busy === 'enable' ? <ShimmerText>Enabling…</ShimmerText> : 'Enable notifications'}
          </button>
        )}
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => void handleSendTest()}
          disabled={busy !== null}
        >
          {busy === 'test' ? <ShimmerText>Sending…</ShimmerText> : 'Send test'}
        </button>
      </div>

      {status ? (
        <div
          className="settings-status notifications-status"
          role={status.kind === 'error' ? 'alert' : 'status'}
        >
          {status.text}
        </div>
      ) : null}
    </>
  );
}
