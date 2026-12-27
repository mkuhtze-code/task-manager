import { supabase } from '@/lib/supabaseClient';
import { apiUrl } from '@/lib/authedFetch';
import { registerWebPushSubscription } from '@/lib/fcm/client';
import { getLegacyVapidPublicKey, isFcmWebConfigured } from '@/lib/fcm/config';

// Browser push registration for the Notifications settings panel.
//
// Two channels share one user-facing control:
//   1. Firebase Cloud Messaging web tokens (existing FCM path), used when the
//      Firebase web config plus web-push certificate are present.
//   2. The legacy VAPID PushManager path, used when Firebase is not
//      configured but NEXT_PUBLIC_VAPID_PUBLIC_KEY is present.
//
// Permission is requested once, directly from the click, before any await.
// Android Chrome drops a permission request that is made after an await, so
// the FCM helper is told permission is already granted.

export const PUSH_ENABLED_KEY = 'dokkit-notifications-enabled';
export const PUSH_TOKEN_KEY = 'dokkit-notification-token';

export type PushChannel = 'fcm' | 'vapid';

export type EnablePushFailureReason =
  | 'denied'
  | 'dismissed'
  | 'unsupported'
  | 'android-shell'
  | 'not-configured'
  | 'service-worker-unavailable'
  | 'token-unavailable'
  | 'api-error'
  | 'timeout';

export type EnablePushResult =
  | { ok: true; channel: PushChannel; token?: string }
  | { ok: false; reason: EnablePushFailureReason; detail?: string };

export type PushUiState = 'loading' | 'on' | 'off' | 'denied' | 'unsupported' | 'android-shell';

function readStoredFlag(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(PUSH_ENABLED_KEY) === '1';
  } catch {
    return false;
  }
}

function writeStoredFlag(on: boolean) {
  if (typeof window === 'undefined') return;
  try {
    if (on) window.localStorage.setItem(PUSH_ENABLED_KEY, '1');
    else window.localStorage.removeItem(PUSH_ENABLED_KEY);
  } catch {
    // Private mode or restricted WebView.
  }
}

function readStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(PUSH_TOKEN_KEY);
  } catch {
    return null;
  }
}

function writeStoredToken(token: string | null) {
  if (typeof window === 'undefined') return;
  try {
    if (token) window.localStorage.setItem(PUSH_TOKEN_KEY, token);
    else window.localStorage.removeItem(PUSH_TOKEN_KEY);
  } catch {
    // Private mode or restricted WebView.
  }
}

/** The Dokkit Android shell exposes its own JS bridge objects. */
export function isAndroidShell(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    DokkitShareFilesNative?: unknown;
    DokkitWidgetsNative?: unknown;
  };
  if (typeof w.DokkitShareFilesNative !== 'undefined' || typeof w.DokkitWidgetsNative !== 'undefined') {
    return true;
  }
  return /;\s*wv\)/i.test(typeof navigator !== 'undefined' ? navigator.userAgent || '' : '');
}

function hasBrowserPushApis(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as { Notification?: unknown }).Notification !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(new ArrayBuffer(rawData.length));
  for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error(message)), ms)),
  ]);
}

async function authedJson(
  url: string,
  method: 'POST' | 'DELETE',
  body?: unknown
): Promise<{ ok: boolean; status: number; json: any }> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const res = await fetch(apiUrl(url), {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body ?? {}),
  });
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { ok: res.ok, status: res.status, json };
}

async function ensureServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  try {
    let registration = await navigator.serviceWorker.getRegistration('/app');
    if (!registration) {
      registration = await navigator.serviceWorker.register('/app/sw.js', { scope: '/app' });
    }
    if (registration.waiting) {
      registration.waiting.postMessage({ type: 'SKIP_WAITING' });
    }
    await withTimeout(
      navigator.serviceWorker.ready,
      15000,
      'Service worker took too long to start.'
    );
    return (await navigator.serviceWorker.getRegistration('/app')) || registration;
  } catch {
    return null;
  }
}

async function registerLegacyVapid(
  registration: ServiceWorkerRegistration,
  publicKey: string
): Promise<EnablePushResult> {
  try {
    const existing = await registration.pushManager.getSubscription();
    const subscription =
      existing ||
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      }));
    const payload = subscription.toJSON ? subscription.toJSON() : null;
    const endpoint = payload?.endpoint || subscription.endpoint;
    const keys = payload?.keys;
    if (!endpoint || !keys?.p256dh || !keys?.auth) {
      return { ok: false, reason: 'token-unavailable', detail: 'Push subscription was incomplete.' };
    }
    const res = await authedJson('/api/subscribe', 'POST', {
      subscription: { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } },
    });
    if (!res.ok) {
      return {
        ok: false,
        reason: 'api-error',
        detail: typeof res.json?.error === 'string' ? res.json.error : `Server error (${res.status}).`,
      };
    }
    writeStoredFlag(true);
    writeStoredToken(null);
    return { ok: true, channel: 'vapid' };
  } catch (err) {
    return {
      ok: false,
      reason: 'token-unavailable',
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

/** Current push state from browser permission and local registration state. */
export async function detectPushState(): Promise<PushUiState> {
  if (typeof window === 'undefined') return 'loading';
  if (!hasBrowserPushApis()) {
    return isAndroidShell() ? 'android-shell' : 'unsupported';
  }
  if (Notification.permission === 'denied') return 'denied';
  if (Notification.permission !== 'granted') return 'off';
  if (readStoredFlag()) return 'on';
  try {
    const registration = await navigator.serviceWorker.getRegistration('/app');
    const subscription = await registration?.pushManager.getSubscription();
    if (subscription) return 'on';
  } catch {
    // No registration or PushManager unavailable in this context.
  }
  return 'off';
}

/**
 * Request permission from the click and register this device. Must be called
 * directly from a click handler so the permission prompt stays in the gesture.
 */
export async function enablePushNotifications(): Promise<EnablePushResult> {
  if (typeof window === 'undefined') return { ok: false, reason: 'unsupported' };
  if (!hasBrowserPushApis()) {
    return { ok: false, reason: isAndroidShell() ? 'android-shell' : 'unsupported' };
  }

  // Permission call first, synchronously in the click handler.
  let permission: NotificationPermission;
  try {
    if (Notification.permission === 'denied') return { ok: false, reason: 'denied' };
    permission =
      Notification.permission === 'granted'
        ? 'granted'
        : await Notification.requestPermission();
  } catch (err) {
    return {
      ok: false,
      reason: 'denied',
      detail: err instanceof Error ? err.message : String(err),
    };
  }
  if (permission !== 'granted') {
    return { ok: false, reason: permission === 'denied' ? 'denied' : 'dismissed' };
  }

  const registration = await ensureServiceWorkerRegistration();
  if (!registration) {
    return { ok: false, reason: 'service-worker-unavailable' };
  }

  const fcmConfigured = isFcmWebConfigured();
  const vapidKey = getLegacyVapidPublicKey();

  if (fcmConfigured) {
    try {
      const result = await withTimeout(
        registerWebPushSubscription({ skipPermissionRequest: true }),
        25000,
        'Push registration timed out.'
      );
      if (result.ok) {
        writeStoredFlag(true);
        writeStoredToken(result.token);
        return { ok: true, channel: 'fcm', token: result.token };
      }
      // Missing config should not stop the legacy VAPID fallback.
      if (result.reason !== 'firebase-not-configured' || !vapidKey) {
        const reason: EnablePushFailureReason =
          result.reason === 'permission-denied'
            ? 'denied'
            : result.reason === 'service-worker-unavailable'
              ? 'service-worker-unavailable'
              : result.reason === 'token-unavailable' || result.reason === 'missing-permission'
                ? 'token-unavailable'
                : result.reason === 'api-error'
                  ? 'api-error'
                  : 'not-configured';
        return { ok: false, reason, detail: result.error };
      }
    } catch (err) {
      if (!vapidKey) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          ok: false,
          reason: /timed out/i.test(message) ? 'timeout' : 'token-unavailable',
          detail: message,
        };
      }
    }
  }

  if (vapidKey) {
    return registerLegacyVapid(registration, vapidKey);
  }

  return { ok: false, reason: 'not-configured' };
}

/** Remove this device's registration. Browser permission stays as the user set it. */
export async function disablePushNotifications(): Promise<{ ok: boolean; detail?: string }> {
  if (typeof window === 'undefined') return { ok: true };
  let ok = true;
  let detail: string | undefined;

  const storedToken = readStoredToken();
  if (storedToken) {
    try {
      const res = await authedJson('/api/fcm-token', 'DELETE', { token: storedToken });
      if (!res.ok) {
        ok = false;
        detail = typeof res.json?.error === 'string' ? res.json.error : undefined;
      }
    } catch {
      // The server cleans stale tokens on the next send.
    }
  }

  try {
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration('/app');
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        const endpoint = subscription.endpoint;
        await subscription.unsubscribe().catch(() => undefined);
        if (endpoint) {
          await authedJson('/api/subscribe', 'DELETE', { endpoint }).catch(() => undefined);
        }
      }
    }
  } catch {
    // Nothing else to remove on this device.
  }

  writeStoredFlag(false);
  writeStoredToken(null);
  return { ok, detail };
}

export function describeEnableFailure(
  result: Extract<EnablePushResult, { ok: false }>,
  options?: { inAndroidShell?: boolean }
): string {
  switch (result.reason) {
    case 'android-shell':
      return 'In the Dokkit Android app, open Android Settings, then Apps, then Dokkit, then Notifications, and allow notifications. The app reads the switches and times below.';
    case 'unsupported':
      return options?.inAndroidShell
        ? 'In the Dokkit Android app, open Android Settings, then Apps, then Dokkit, then Notifications, and allow notifications. The app reads the switches and times below.'
        : 'This browser does not support push notifications. Open Dokkit in Chrome on Android or in another modern browser.';
    case 'denied':
      return 'Notifications are blocked for this site. In Chrome, tap the site controls next to the address bar, allow notifications, then try again. On Android, also check Settings, Apps, Chrome, Notifications.';
    case 'dismissed':
      return 'Permission was not granted. Tap Enable notifications again and choose Allow.';
    case 'service-worker-unavailable':
      return 'The background service worker did not start. Refresh the page and try again.';
    case 'token-unavailable':
      return 'Could not get a push token for this device. Check that notifications are allowed, then try again.';
    case 'api-error':
      return result.detail
        ? `Could not register this device for notifications: ${result.detail}`
        : 'Could not register this device for notifications. Try again.';
    case 'timeout':
      return 'Push registration timed out. Check your connection, then try again.';
    case 'not-configured':
    default:
      return 'Notifications are not set up yet. Ask support to finish setup.';
  }
}
