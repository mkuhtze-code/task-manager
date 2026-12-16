'use client';

import './preferences.css';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { apiUrl, authedFetch } from '@/lib/authedFetch';
import { registerWebPushSubscription } from '@/lib/fcm/client';
import AppHeader from '@/components/AppHeader';
import Link from 'next/link';
import { useEntitlements } from '@/hooks/useEntitlements';
import LocationAutocomplete from '@/components/LocationAutocomplete';
import SavedPlacesPanel from '@/components/SavedPlacesPanel';
import LearnedCapturePanel from '@/components/LearnedCapturePanel';
import NextTaskRulesPanel from '@/components/NextTaskRulesPanel';
import type { MeetingExportPreferences } from '@/lib/meetingExport';
import { DEFAULT_MEETING_EXPORT_PREFS, normalizeMeetingExportPrefs } from '@/lib/meetingExport';
import type { SequentialFitEodPolicy } from '@/lib/today/sequentialFit';
import { describeCalendarSync } from '@/lib/calendar/recovery';

const DAY_OPTIONS: { label: string; name: string; value: number }[] = [
  { label: 'M', name: 'Monday', value: 1 },
  { label: 'T', name: 'Tuesday', value: 2 },
  { label: 'W', name: 'Wednesday', value: 3 },
  { label: 'T', name: 'Thursday', value: 4 },
  { label: 'F', name: 'Friday', value: 5 },
  { label: 'S', name: 'Saturday', value: 6 },
  { label: 'S', name: 'Sunday', value: 0 },
];

// The existing read-only Microsoft Calendar journey is available now that
// first-sync and selection-sync failures are surfaced without losing selection.
const CALENDAR_CONNECT_ENABLED = true;

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function InfoIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2" />
      <path d="M12 11v5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <circle cx="12" cy="8" r="1.1" fill="currentColor" />
    </svg>
  );
}

type Theme = 'light' | 'dark' | 'system';

function applyTheme(theme: Theme) {
  if (typeof window === 'undefined') return;
  let resolved: 'light' | 'dark' = theme === 'system'
    ? (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : theme;
  if (resolved === 'dark') {
    document.documentElement.setAttribute('data-theme', 'dark');
  } else {
    document.documentElement.removeAttribute('data-theme');
  }
  try {
    localStorage.setItem('dokkit-theme', theme);
  } catch (e) {}
}

export default function Preferences() {
  const [session, setSession] = useState<any>(null);
  const { entitlements, loading: entitlementsLoading } = useEntitlements(session?.user?.id);
  const [workStart, setWorkStart] = useState('08:00');
  const [workEnd, setWorkEnd] = useState('16:00');
  const [workDays, setWorkDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [workLocationPreferences, setWorkLocationPreferences] = useState<Record<string, 'home' | 'office' | 'flexible'>>({});
  const [notificationStyle, setNotificationStyle] = useState<'default' | 'silent'>('default');
  const [notifStatus, setNotifStatus] = useState('');
  const [savedMsg, setSavedMsg] = useState('');
  const [themeMsg, setThemeMsg] = useState('');

  const [theme, setTheme] = useState<Theme>(() => {
    if (typeof window === 'undefined') return 'system';
    try {
      const stored = localStorage.getItem('dokkit-theme') as Theme | null;
      return stored || 'system';
    } catch (e) {
      return 'system';
    }
  });

  type SortMode = 'capacity_first' | 'due_today_first' | 'manual' | 'oldest_first' | 'newest_first' | 'geo_aware';
  const [sortMode, setSortMode] = useState<SortMode>('capacity_first');
  const [sortSavedMsg, setSortSavedMsg] = useState('');
  const [todayFitEodPolicy, setTodayFitEodPolicy] = useState<SequentialFitEodPolicy>('allow_start_carry');
  const [todayFitSavedMsg, setTodayFitSavedMsg] = useState('');

  const [calendarConnection, setCalendarConnection] = useState<{
    provider: string;
    connected_email: string | null;
    sync_status: string | null;
    sync_error: string | null;
    last_sync_at: string | null;
  } | null>(null);
  const [calendarMessage, setCalendarMessage] = useState('');
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [retryingCalendarSync, setRetryingCalendarSync] = useState(false);

  const [calendarConnectionsState, setCalendarConnectionsState] = useState<
    Array<{
      connection_id: string;
      provider: string;
      connected_email: string | null;
      calendars: Array<{
        id: string;
        provider_calendar_id: string;
        name: string;
        is_default: boolean;
        selected: boolean;
      }>;
    }>
  >([]);
  const [calendarsSavingId, setCalendarsSavingId] = useState<string | null>(null);
  const [calendarListMsg, setCalendarListMsg] = useState('');

  const [exportPrefs, setExportPrefs] = useState<MeetingExportPreferences>(DEFAULT_MEETING_EXPORT_PREFS);
  const [exportPrefsMsg, setExportPrefsMsg] = useState('');

  const [homeLocation, setHomeLocation] = useState('');
  const [homeCoords, setHomeCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [workLocation, setWorkLocation] = useState('');
  const [workCoords, setWorkCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [placesSavedMsg, setPlacesSavedMsg] = useState('');
  const [placesSaving, setPlacesSaving] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
  }, []);

  useEffect(() => {
    if (session) {
      loadSettings();
      loadCalendarConnection();
      loadExternalCalendars();
    }
  }, [session]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('calendar') === 'connected') {
      setCalendarMessage('Calendar connected and synced. Selected commitments are included in Today.');
    } else if (params.get('calendar') === 'connected_sync_error') {
      setCalendarMessage('Calendar connected, but the first sync did not complete. The background sync will retry automatically.');
    } else if (params.get('calendar') === 'denied') {
      setCalendarMessage('You chose not to connect your calendar. No changes were made.');
    } else if (params.get('calendar') === 'expired') {
      setCalendarMessage('That connection link expired — try again.');
    } else if (params.get('calendar') === 'invalid' || params.get('calendar') === 'missing') {
      setCalendarMessage('That connection link was incomplete or invalid — please try again.');
    } else if (params.get('calendar') === 'not_authed') {
      setCalendarMessage('Please sign in again, then reconnect your calendar.');
    } else if (params.get('calendar') === 'plan_required') {
      setCalendarMessage('Calendar integration is available on the Dokkit plan. View your plan to continue.');
    } else if (params.get('calendar') === 'error') {
      setCalendarMessage('Could not connect your calendar. Please try again.');
    }
    if (params.get('calendar')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  async function loadSettings() {
    const userId = session.user.id;
    const { data: settings } = await supabase
      .from('user_settings')
      .select('work_start, work_end, work_days, work_location_preferences, notification_style, sort_mode, today_fit_eod_policy, theme, home_location_text, home_lat, home_lng, work_location_text, work_lat, work_lng, meeting_export_prefs')
      .eq('user_id', userId)
      .maybeSingle();
    if (settings) {
      setExportPrefs(normalizeMeetingExportPrefs(settings.meeting_export_prefs));
      setSortMode((settings.sort_mode as SortMode) || 'capacity_first');
      setTodayFitEodPolicy(
        settings.today_fit_eod_policy === 'strict_finish' ? 'strict_finish' : 'allow_start_carry'
      );
      setWorkStart(settings.work_start || '08:00');
      setWorkEnd(settings.work_end || '16:00');
      setWorkDays(settings.work_days && settings.work_days.length > 0 ? settings.work_days : [1, 2, 3, 4, 5]);
      const locationPrefs = settings.work_location_preferences && typeof settings.work_location_preferences === 'object' ? settings.work_location_preferences : {};
      setWorkLocationPreferences(Object.fromEntries(Object.entries(locationPrefs).map(([day, value]) => [day, value === 'home' || value === 'office' ? value : 'flexible'])));
      setNotificationStyle(settings.notification_style || 'default');
      const storedTheme = (settings.theme as Theme) || 'system';
      setTheme(storedTheme);
      applyTheme(storedTheme);

      setHomeLocation(settings.home_location_text || '');
      if (settings.home_lat != null && settings.home_lng != null) {
        setHomeCoords({ lat: settings.home_lat, lng: settings.home_lng });
      }
      setWorkLocation(settings.work_location_text || '');
      if (settings.work_lat != null && settings.work_lng != null) {
        setWorkCoords({ lat: settings.work_lat, lng: settings.work_lng });
      }
    }
  }


  // All preferences share one persistence contract. UPDATE can return no error
  // when RLS filters out zero matching rows, so use an upsert keyed by user_id,
  // then read back and verify the exact fields before reporting success.
  async function persistUserSettings(patch: Record<string, any>): Promise<string | null> {
    const userId = session?.user?.id;
    if (!userId) return 'Please sign in again before saving preferences.';

    const fields = Object.keys(patch);
    const { data, error } = await supabase
      .from('user_settings')
      .upsert({ user_id: userId, ...patch }, { onConflict: 'user_id' })
      .select(['user_id', ...fields].join(', '))
      .single();

    if (error) return error.message;
    if (!data) return 'The database did not confirm the saved preferences.';

    const stableJson = (value: unknown): string => {
      if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
      if (value && typeof value === 'object') {
        const record = value as Record<string, unknown>;
        return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`).join(',')}}`;
      }
      return JSON.stringify(value) ?? String(value);
    };

    for (const [key, expected] of Object.entries(patch)) {
      const actual = (data as unknown as Record<string, unknown>)[key];
      const matches = typeof expected === 'number'
        ? Number(actual) === expected
        : stableJson(actual) === stableJson(expected);
      if (!matches) return `Saved preferences could not be verified (${key}). Please try again.`;
    }
    return null;
  }

  async function loadCalendarConnection() {
    const { data } = await supabase
      .from('calendar_connections')
      .select('provider, connected_email, sync_status, sync_error, last_sync_at')
      .eq('user_id', session.user.id)
      .eq('provider', 'microsoft')
      .order('created_at', { ascending: true })
      .limit(1);
    const row = Array.isArray(data) ? data[0] : null;
    setCalendarConnection(row || null);
  }

  async function loadExternalCalendars() {
    try {
      const res = await fetch(apiUrl('/api/calendar/calendars'), {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCalendarListMsg(payload?.error || 'Could not load calendars. Refresh and try again.');
        return;
      }
      if (Array.isArray(payload?.connections)) {
        setCalendarConnectionsState(payload.connections);
        setCalendarListMsg('');
      } else {
        setCalendarListMsg('Calendar list was incomplete. Refresh and try again.');
      }
    } catch {
      setCalendarListMsg('Could not load calendars. Check your connection and try again.');
    }
  }

  async function toggleExternalCalendar(calendar: { id: string; selected: boolean }) {
    const next = !calendar.selected;
    setCalendarsSavingId(calendar.id);
    setCalendarListMsg('');
    try {
      const res = await fetch(apiUrl('/api/calendar/calendars'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ calendarId: calendar.id, selected: next }),
      });
      const payload = await res.json();
      if (!res.ok || !payload?.ok) {
        setCalendarListMsg(payload?.error || 'Could not update calendars — try again.');
        return;
      }
      setCalendarConnectionsState((prev) =>
        prev.map((conn) => ({
          ...conn,
          calendars: conn.calendars.map((c) =>
            c.id === calendar.id ? { ...c, selected: next } : c
          ),
        }))
      );
      if (payload.syncStatus === 'error') {
        const message =
          payload.syncError || 'Calendar selection was saved, but syncing changes failed. Try again shortly.';
        setCalendarListMsg(message);
        setCalendarConnection((prev) =>
          prev ? { ...prev, sync_status: 'error', sync_error: message } : prev
        );
      } else {
        setCalendarListMsg('Calendar selection saved and synced.');
        setCalendarConnection((prev) =>
          prev ? { ...prev, sync_status: 'ok', sync_error: null } : prev
        );
      }
    } catch {
      setCalendarListMsg('Could not update calendars — try again.');
    } finally {
      setCalendarsSavingId(null);
    }
  }

  async function connectCalendar() {
    setConnecting(true);
    setCalendarMessage('');
    try {
      const payload = await authedFetch('/api/auth/microsoft/connect', {});
      if (payload?.url) {
        window.location.assign(payload.url);
        return;
      }
      setCalendarMessage(payload?.error || 'Could not start connecting your calendar. Please try again.');
      setConnecting(false);
    } catch {
      setCalendarMessage('Could not start connecting your calendar. Please try again.');
      setConnecting(false);
    }
  }

  async function disconnectCalendar() {
    setDisconnecting(true);
    setCalendarMessage('');
    try {
      const res = await fetch(apiUrl('/api/auth/microsoft/disconnect'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({}),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || !payload?.ok) {
        setCalendarMessage(payload?.error || 'Could not disconnect the calendar. Try again.');
        return;
      }
      setCalendarConnection(null);
      setCalendarConnectionsState([]);
      setCalendarListMsg('');
      setCalendarMessage('Calendar disconnected.');
    } catch {
      setCalendarMessage('Could not disconnect the calendar. Check your connection and try again.');
    } finally {
      setDisconnecting(false);
    }
  }

  async function retryCalendarSync() {
    setRetryingCalendarSync(true);
    setCalendarMessage('');
    try {
      const res = await fetch(apiUrl('/api/calendar/sync-now'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({}),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || !payload?.ok) {
        setCalendarMessage(payload?.error || 'Could not sync the calendar. Try again shortly.');
        setCalendarConnection((prev) =>
          prev ? { ...prev, sync_status: 'error' } : prev
        );
        return;
      }

      setCalendarMessage('Calendar synced. Selected commitments are included in Today.');
      setCalendarConnection((prev) =>
        prev ? { ...prev, sync_status: 'ok', sync_error: null } : prev
      );
      await Promise.all([loadCalendarConnection(), loadExternalCalendars()]);
    } catch {
      setCalendarMessage('Could not sync the calendar. Check your connection and try again.');
    } finally {
      setRetryingCalendarSync(false);
    }
  }

  function toggleDay(day: number) {
    setWorkDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b)
    );
  }

  async function saveWorkHours() {
    if (!session?.user?.id) {
      setSavedMsg('Please sign in again before saving work hours.');
      setTimeout(() => setSavedMsg(''), 4000);
      return;
    }

    const nextWorkHours = {
      workStart,
      workEnd,
      workDays: [...workDays],
      workLocationPreferences: { ...workLocationPreferences },
    };
    const error = await persistUserSettings({
      work_start: nextWorkHours.workStart,
      work_end: nextWorkHours.workEnd,
      work_days: nextWorkHours.workDays,
      work_location_preferences: workLocationPreferences,
    });

    if (error) {
      setSavedMsg('Could not save: ' + error);
      setTimeout(() => setSavedMsg(''), 4000);
      return;
    }

    // Saving is only complete once the active app has been told to replace its
    // cached work-window values. Today listens and recomputes capacity/routes.
    window.dispatchEvent(new CustomEvent('dokkit:work-hours-changed', {
      detail: nextWorkHours,
    }));
    setSavedMsg('Work hours saved and applied.');
    setTimeout(() => setSavedMsg(''), 2500);
  }

  async function saveSortMode(mode: SortMode) {
    const previous = sortMode;
    setSortMode(mode);
    const error = await persistUserSettings({ sort_mode: mode });
    if (error) {
      setSortMode(previous);
      setSortSavedMsg('Could not save: ' + error);
      setTimeout(() => setSortSavedMsg(''), 4000);
      return;
    }
    setSortSavedMsg('Saved.');
    setTimeout(() => setSortSavedMsg(''), 1500);
  }

  async function saveTodayFitEodPolicy(policy: SequentialFitEodPolicy) {
    const previous = todayFitEodPolicy;
    setTodayFitEodPolicy(policy);
    setTodayFitSavedMsg('Saving…');
    const error = await persistUserSettings({ today_fit_eod_policy: policy });
    if (error) {
      setTodayFitEodPolicy(previous);
      setTodayFitSavedMsg('Could not save this setting. Try again.');
      return;
    }
    window.dispatchEvent(new CustomEvent('dokkit:today-fit-policy-changed', { detail: policy }));
    setTodayFitSavedMsg('Saved.');
    setTimeout(() => setTodayFitSavedMsg(''), 2500);
  }

  async function saveNotificationStyle(style: 'default' | 'silent') {
    const previous = notificationStyle;
    setNotificationStyle(style);
    const error = await persistUserSettings({ notification_style: style });
    if (error) {
      setNotificationStyle(previous);
      setNotifStatus('Could not save notification setting: ' + error);
      setTimeout(() => setNotifStatus(''), 4000);
    }
  }

  async function saveTheme(next: Theme) {
    const previous = theme;
    setTheme(next);
    applyTheme(next);
    const error = await persistUserSettings({ theme: next });
    if (error) {
      setTheme(previous);
      applyTheme(previous);
      setThemeMsg('Could not save theme: ' + error);
      setTimeout(() => setThemeMsg(''), 4000);
      return;
    }
    setThemeMsg('');
  }

  async function saveExportPrefs(next: MeetingExportPreferences) {
    const previous = exportPrefs;
    setExportPrefs(next);
    const error = await persistUserSettings({ meeting_export_prefs: next });
    if (error) {
      setExportPrefs(previous);
      setExportPrefsMsg('Could not save: ' + error);
      setTimeout(() => setExportPrefsMsg(''), 4000);
      return;
    }
    setExportPrefsMsg('Saved.');
    setTimeout(() => setExportPrefsMsg(''), 1500);
  }

  function toggleExportPref(key: keyof MeetingExportPreferences) {
    if (typeof exportPrefs[key] !== 'boolean') return;
    void saveExportPrefs({ ...exportPrefs, [key]: !exportPrefs[key] });
  }

  async function saveHomeWork() {
    setPlacesSaving(true);
    const error = await persistUserSettings({
      home_location_text: homeLocation || null,
      home_lat: homeCoords?.lat ?? null,
      home_lng: homeCoords?.lng ?? null,
      work_location_text: workLocation || null,
      work_lat: workCoords?.lat ?? null,
      work_lng: workCoords?.lng ?? null,
    });
    setPlacesSaving(false);
    setPlacesSavedMsg(error ? 'Could not save: ' + error : 'Saved.');
    setTimeout(() => setPlacesSavedMsg(''), 2000);
  }

  async function enableNotifications() {
    try {
      if (typeof window === 'undefined' || !('Notification' in window)) {
        setNotifStatus('Notifications are not supported in this browser.');
        return;
      }
      if (!('serviceWorker' in navigator)) {
        setNotifStatus('Service workers are required for notifications.');
        return;
      }

      // Fast path: already blocked — requestPermission() will not show a dialog.
      if (Notification.permission === 'denied') {
        setNotifStatus(
          'Permission blocked — allow notifications for this site in browser settings, then try again.'
        );
        return;
      }

      setNotifStatus(
        Notification.permission === 'granted'
          ? 'Permission already granted — setting up…'
          : 'Requesting permission…'
      );

      const permission = await Promise.race([
        Notification.requestPermission(),
        new Promise<NotificationPermission>((_, reject) =>
          setTimeout(
            () =>
              reject(
                new Error(
                  'Permission prompt timed out. Check the browser address bar for a blocked notification icon, or allow notifications in site settings.'
                )
              ),
            20000
          )
        ),
      ]);

      if (permission !== 'granted') {
        setNotifStatus(
          permission === 'denied'
            ? 'Permission blocked — allow notifications for this site in browser settings.'
            : 'Permission was not granted.'
        );
        return;
      }

      setNotifStatus('Setting up this device…');
      // Ensure SW is registered before FCM/token work (can hang on .ready otherwise).
      let registration = await navigator.serviceWorker.getRegistration('/app');
      if (!registration) {
        registration = await navigator.serviceWorker.register('/app/sw.js', {
          scope: '/app',
        });
      }
      await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<never>((_, reject) =>
          setTimeout(
            () =>
              reject(
                new Error(
                  'Service worker took too long. Refresh the page and try again.'
                )
              ),
            15000
          )
        ),
      ]);

      setNotifStatus('Getting push token…');
      const result = await Promise.race([
        registerWebPushSubscription(),
        new Promise<never>((_, reject) =>
          setTimeout(
            () =>
              reject(
                new Error(
                  'Push registration timed out. Check that Firebase/VAPID is configured, then try again.'
                )
              ),
            25000
          )
        ),
      ]);

      if (!result.ok) {
        const hints: Record<string, string> = {
          'permission-denied':
            'Permission was not granted. Allow notifications for this site in browser settings.',
          'firebase-not-configured':
            'Push is not configured (Firebase web config / VAPID key missing on the server build).',
          'service-worker-unavailable':
            'Service worker failed to start. Refresh and try again.',
          unsupported: 'Push is not supported in this browser.',
          'token-unavailable':
            'Could not get a push token. Try again, or check that notifications are allowed.',
          'api-error': result.error || 'Could not register this device.',
        };
        setNotifStatus(
          hints[result.reason] ||
            result.error ||
            result.reason ||
            'Could not enable notifications.'
        );
        return;
      }

      setNotifStatus('Notifications enabled.');
    } catch (e: any) {
      setNotifStatus('Something went wrong: ' + (e?.message || String(e)));
    }
  }

  async function sendTestNotification() {
    setNotifStatus('Sending test notification...');
    try {
      const res = await fetch(apiUrl('/api/send-test-notification'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({} as { error?: string }));
      setNotifStatus(res.ok ? 'Test notification sent — check your phone.' : 'Couldn’t send the test notification: ' + (data.error || 'unknown error'));
    } catch {
      setNotifStatus('Couldn’t send the test notification. Check your connection and try again.');
    }
  }

  // One truthful reading of the connection, used for the status line and the
  // retry control. A failed or behind sync keeps its saved selection and cached
  // commitments until the next sync succeeds.
  const calendarSync = describeCalendarSync({
    syncStatus: calendarConnection?.sync_status ?? null,
    syncError: calendarConnection?.sync_error ?? null,
    lastSyncAt: calendarConnection?.last_sync_at ?? null,
  });

  if (!session) {
    return (
      <div className="app-shell">
        <AppHeader title="Preferences" utilityDoneHref="/" />
        <p className="settings-help prefs-signin">Sign in on the main page first.</p>
      </div>
    );
  }

  return (
    <div className="app-shell prefs-page">
      <AppHeader title="Preferences" utilityDoneHref="/" />

      <div className="prefs-body">
        <header className="prefs-hero">
          <p className="prefs-hero__eyebrow">Dokkit · Settings</p>
          <h1>Make the day fit you.</h1>
          <p className="prefs-intro">
            How Dokkit behaves for you — hours, places, order, and alerts.
            Plan, security, and data live in{' '}
            <Link href="/account" className="prefs-account-link">
              Account
            </Link>
            .
          </p>
        </header>

        <div className="prefs-layout">
          <nav className="prefs-nav" aria-label="Preferences sections">
            <span className="prefs-nav__label">Settings</span>
            <a href="#prefs-look">Appearance</a>
            <a href="#prefs-day">Work pattern</a>
            <a href="#prefs-today">Today behavior</a>
            <a href="#prefs-meetings">Meetings &amp; calendar</a>
            <a href="#prefs-places">Saved places</a>
            <a href="#prefs-alerts">Notifications</a>
          </nav>
          <div className="prefs-content">
        <div className="prefs-section" id="prefs-look">
          <div className="prefs-section-label">Look</div>
      <div className="settings-panel">
        <div className="settings-panel-title">Appearance</div>
        <div className="segmented">
          {([
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
            { value: 'system', label: 'System' },
          ] as { value: Theme; label: string }[]).map((opt) => (
            <button
              key={opt.value}
              className={theme === opt.value ? 'segmented-btn active' : 'segmented-btn'}
              onClick={() => saveTheme(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
        {themeMsg && <div className="settings-status" role="alert">{themeMsg}</div>}
      </div>
        </div>

        <div className="prefs-section" id="prefs-day">
          <div className="prefs-section-label">Day</div>
      <div className="settings-panel">
        <div className="settings-panel-title">Work hours</div>
        <div className="settings-row">
          <input type="time" className="ux-field-control" value={workStart} onChange={(e) => setWorkStart(e.target.value)} />
          <span className="prefs-to">to</span>
          <input type="time" className="ux-field-control" value={workEnd} onChange={(e) => setWorkEnd(e.target.value)} />
        </div>

        <span className="settings-label">Work days</span>
        <div className="day-toggle-row">
          {DAY_OPTIONS.map((d) => (
            <button
              key={d.value}
              type="button"
              className={workDays.includes(d.value) ? 'day-toggle-btn active' : 'day-toggle-btn'}
              onClick={() => toggleDay(d.value)}
              aria-label={d.name}
              aria-pressed={workDays.includes(d.value)}
            >
              {d.label}
            </button>
          ))}
        </div>
        <div className="workday-location-preferences">
          <span className="settings-label">Usual work location</span>
          <p className="settings-hint">A starting preference for each working day. The actual day can always be different.</p>
          {DAY_OPTIONS.filter((d) => workDays.includes(d.value)).map((d) => (
            <label className="workday-location-row" key={d.value}>
              <span>{d.name}</span>
              <select
                value={workLocationPreferences[String(d.value)] ?? 'flexible'}
                onChange={(event) => setWorkLocationPreferences((current) => ({ ...current, [String(d.value)]: event.target.value as 'home' | 'office' | 'flexible' }))}
                aria-label={d.name + ' usual work location'}
              >
                <option value="home">Work from home</option>
                <option value="office">Work from office</option>
                <option value="flexible">No default</option>
              </select>
            </label>
          ))}
        </div>

        <div className="settings-row">
          <button className="btn btn-ghost" onClick={saveWorkHours}>Save</button>
          {savedMsg && <span className="settings-saved">{savedMsg}</span>}
        </div>
      </div>

      <div className="settings-panel">
        <div className="settings-panel-title">Home & work</div>
        <p className="settings-help">
          Base pins for drive time — work during work hours, home otherwise.
        </p>

        <span className="settings-label">Home</span>
        <LocationAutocomplete
          value={homeLocation}
          placeholder="Home address"
          onChange={setHomeLocation}
          onPlaceSelected={(result) => {
            setHomeLocation(result.formattedAddress);
            setHomeCoords({ lat: result.lat, lng: result.lng });
          }}
        />

        <span className="settings-label">Work / office</span>
        <LocationAutocomplete
          value={workLocation}
          placeholder="Work address"
          onChange={setWorkLocation}
          onPlaceSelected={(result) => {
            setWorkLocation(result.formattedAddress);
            setWorkCoords({ lat: result.lat, lng: result.lng });
          }}
        />

        <div className="settings-row">
          <button className="btn btn-ghost" onClick={saveHomeWork} disabled={placesSaving}>
            {placesSaving ? 'Saving…' : 'Save'}
          </button>
          {placesSavedMsg && <span className="settings-saved">{placesSavedMsg}</span>}
        </div>
      </div>
        </div>

        <div className="prefs-section" id="prefs-today">
          <div className="prefs-section-label">Today</div>
      <div className="settings-panel">
        <div className="settings-panel-title">Task order</div>
        <p className="settings-help">
          How Today arranges the list. Manual adds drag handles.
        </p>
        <div className="sort-option-grid">
          {([
            { value: 'capacity_first', label: 'Fits today first', desc: 'Tasks that fit the time left float up — the rest are flagged, not hidden' },
            { value: 'due_today_first', label: 'Due today first', desc: 'Due-today tasks float to the top' },
            { value: 'geo_aware', label: 'Route-aware', desc: 'Located tasks ordered by drive distance from home or work' },
            { value: 'manual', label: 'Manual', desc: 'Drag to arrange exactly how you want' },
            { value: 'oldest_first', label: 'Oldest first', desc: 'By when each task was added' },
            { value: 'newest_first', label: 'Newest first', desc: 'Most recently added on top' },
          ] as { value: SortMode; label: string; desc: string }[]).map((opt) => (
            <button
              key={opt.value}
              className={sortMode === opt.value ? 'sort-option-btn active' : 'sort-option-btn'}
              onClick={() => saveSortMode(opt.value)}
            >
              <span className="sort-option-label">{opt.label}</span>
              <span className="sort-option-desc">{opt.desc}</span>
            </button>
          ))}
        </div>
        {sortSavedMsg && <span className="settings-saved">{sortSavedMsg}</span>}
      </div>

      <div className="settings-panel">
        <div className="settings-panel-title">End-of-day fit</div>
        <p className="settings-help">
          Affects what Today marks as fitting the remaining time. This setting does not reorder tasks.
        </p>
        <div className="sort-option-grid">
          {([
            {
              value: 'allow_start_carry',
              label: 'Allow starting work that may carry past end of day',
              desc: 'A task can fit if there is time to start it, even when it may finish later.',
            },
            {
              value: 'strict_finish',
              label: 'Only include work that can finish before end of day',
              desc: 'A task fits only when its full estimate fits in the remaining flexible time.',
            },
          ] as { value: SequentialFitEodPolicy; label: string; desc: string }[]).map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={todayFitEodPolicy === opt.value ? 'sort-option-btn active' : 'sort-option-btn'}
              aria-pressed={todayFitEodPolicy === opt.value}
              onClick={() => void saveTodayFitEodPolicy(opt.value)}
            >
              <span className="sort-option-label">{opt.label}</span>
              <span className="sort-option-desc">{opt.desc}</span>
            </button>
          ))}
        </div>
        {todayFitSavedMsg && <span className="settings-saved" role="status">{todayFitSavedMsg}</span>}
      </div>
        </div>

        <div className="prefs-section" id="prefs-meetings">
          <div className="prefs-section-label">Meetings</div>
          {!entitlements.canUseMeetings ? (
            <div className="settings-panel">
              <p className="prefs-plan-note">
                Meeting export defaults are available on the Dokkit plan.{' '}
                <Link href="/account/billing">View plan</Link>
              </p>
            </div>
          ) : (
            <div className="settings-panel">
              <div className="settings-panel-title">Export defaults</div>
        <p className="settings-help">
          Starting point for new exports — changeable on Review each time.
        </p>

        <span className="settings-label">Export type</span>
        <div className="segmented">
          {([
            { value: 'pdf', label: 'PDF' },
            { value: 'evidence_package', label: 'Evidence package' },
            { value: 'both', label: 'Both' },
          ] as { value: 'pdf' | 'evidence_package' | 'both'; label: string }[]).map((opt) => (
            <button
              key={opt.value}
              className={exportPrefs.exportType === opt.value ? 'segmented-btn active' : 'segmented-btn'}
              onClick={() => saveExportPrefs({ ...exportPrefs, exportType: opt.value })}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <span className="settings-label">Include by default</span>
        <div className="settings-check-list">
          {([
            { key: 'includeParticipants', label: 'Participants' },
            { key: 'includeObservations', label: 'Observations' },
            { key: 'includeDecisions', label: 'Decisions' },
            { key: 'includeActions', label: 'Actions' },
            { key: 'includeNotes', label: 'Notes (raw capture)' },
            { key: 'includePhotos', label: 'Photos' },
            { key: 'includeAudio', label: 'Voice notes' },
          ] as { key: keyof MeetingExportPreferences; label: string }[]).map((row) => (
            <button key={row.key} className="settings-check-row" onClick={() => toggleExportPref(row.key)} aria-pressed={Boolean(exportPrefs[row.key])}>
              <span className="export-check">{Boolean(exportPrefs[row.key]) ? (
                <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
                  <path d="M1.5 5.5l2.5 2.5L9.5 3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              ) : null}</span>
              <span className="settings-check-label">{row.label}</span>
            </button>
          ))}
        </div>

        <span className="settings-label">Transcripts</span>
        <button className="settings-check-row" onClick={() => toggleExportPref('transcribe')} aria-pressed={Boolean(exportPrefs.transcribe)} style={{ border: '1px solid var(--line)', borderRadius: 'var(--radius-sm)' }}>
          <span className="export-check">{Boolean(exportPrefs.transcribe) ? (
            <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
              <path d="M1.5 5.5l2.5 2.5L9.5 3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          ) : null}</span>
          <span className="settings-check-label">Write transcripts of voice notes</span>
        </button>
        <p className="settings-hint">
          No transcription provider is set up yet — transcripts come with the export once one is connected.
          Voice notes always export with or without a transcript.
        </p>

        <span className="settings-label">PDF photo quality</span>
        <div className="segmented">
          {([
            { value: 'standard', label: 'Standard' },
            { value: 'compact', label: 'Compact' },
            { value: 'keep_quality', label: 'Keep quality' },
          ] as { value: 'standard' | 'compact' | 'keep_quality'; label: string }[]).map((opt) => (
            <button
              key={opt.value}
              className={exportPrefs.pdfQuality === opt.value ? 'segmented-btn active' : 'segmented-btn'}
              onClick={() => saveExportPrefs({ ...exportPrefs, pdfQuality: opt.value })}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <p className="settings-hint">Photos in the record are re-encoded for the PDF. The evidence package always keeps your originals untouched.</p>

        {exportPrefsMsg && <span className="settings-saved">{exportPrefsMsg}</span>}
            </div>
          )}
        </div>

      {CALENDAR_CONNECT_ENABLED && (
      entitlementsLoading ? (
        <div className="settings-panel">
          <p className="settings-help">Checking calendar access…</p>
        </div>
      ) : entitlements.canUseCalendar ? (
      <div className="settings-panel">
        <div className="settings-panel-title">Calendar</div>
        {calendarMessage && <div className="settings-status">{calendarMessage}</div>}
        {calendarConnection ? (
          <>
            <p className="settings-help">
              Connected Microsoft{calendarConnection.connected_email ? ` as ${calendarConnection.connected_email}` : ''}.
              External commitments pull into Today and drop off when they end.
            </p>
            <p className="settings-hint" data-calendar-sync={calendarSync.state}>
              ✓ Calendar access (read-only). {calendarSync.label}
              {calendarSync.detail ? ` — ${calendarSync.detail}` : ''}
            </p>
            {calendarConnectionsState.map((conn) => (
              <div key={conn.connection_id}>
                {conn.calendars.length > 0 && (
                  <>
                    <span className="settings-label">Calendars for Today</span>
                    <div className="settings-check-list">
                      {conn.calendars.map((cal) => (
                        <button
                          key={cal.id}
                          className="settings-check-row"
                          onClick={() => toggleExternalCalendar(cal)}
                          aria-pressed={cal.selected}
                          disabled={calendarsSavingId === cal.id}
                        >
                          <span className="export-check">{cal.selected ? (
                            <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
                              <path d="M1.5 5.5l2.5 2.5L9.5 3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          ) : null}</span>
                          <span className="settings-check-label">{cal.name}{cal.is_default ? ' (default)' : ''}</span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            ))}
            {calendarListMsg && <span className="settings-status">{calendarListMsg}</span>}
            {calendarSync.canRetry && (
              <button
                className="btn btn-ghost"
                onClick={retryCalendarSync}
                disabled={retryingCalendarSync}
              >
                {retryingCalendarSync ? 'Syncing…' : 'Retry calendar sync'}
              </button>
            )}
            <button className="btn btn-ghost" onClick={disconnectCalendar} disabled={disconnecting}>
              {disconnecting ? 'Disconnecting…' : 'Disconnect calendar'}
            </button>
          </>
        ) : (
          <>
            <p className="settings-help">
              Meetings block capacity in Today while they run. Read-only, synced automatically.
            </p>
            <button className="btn btn-steel ux-button ux-button--primary" onClick={connectCalendar} disabled={connecting}>
              {connecting ? 'Connecting…' : 'Connect Microsoft Calendar'}
            </button>
          </>
        )}
      </div>
      ) : (
        <div className="settings-panel">
          <p className="prefs-plan-note">
            Calendar integration is available on the Dokkit plan.{' '}
            <Link href="/account/billing">View plan</Link>
          </p>
        </div>
      )
      )}

        <div className="prefs-section" id="prefs-places">
          <div className="prefs-section-label">Saved places</div>
          <SavedPlacesPanel userId={session?.user?.id ?? null} />
        </div>

        <div className="prefs-section" id="prefs-learned">
          <div className="prefs-section-label">What Dokkit has learned</div>
          <LearnedCapturePanel userId={session?.user?.id ?? null} />
        </div>

        <div className="prefs-section" id="prefs-next-order">
          <div className="prefs-section-label">Next work order</div>
          <NextTaskRulesPanel userId={session?.user?.id ?? null} />
        </div>

        <div className="prefs-section" id="prefs-alerts">
          <div className="prefs-section-label">Alerts</div>
      <div className="settings-panel">
        <div className="settings-panel-title">Notifications</div>
        <p className="settings-help">
          A quiet nudge near and over estimate — aware, not nagging.
        </p>

        <div className="settings-row">
          <button className="btn btn-steel ux-button ux-button--primary" onClick={enableNotifications}>Enable notifications</button>
          <button className="btn-text ux-button ux-button--quiet" onClick={sendTestNotification}>Send test</button>
        </div>

        <div className="settings-row">
          <span className="settings-label">Style</span>
          <div className="segmented" style={{ maxWidth: 160 }}>
            <button
              className={notificationStyle === 'default' ? 'segmented-btn active' : 'segmented-btn'}
              onClick={() => saveNotificationStyle('default')}
            >
              Default
            </button>
            <button
              className={notificationStyle === 'silent' ? 'segmented-btn active' : 'segmented-btn'}
              onClick={() => saveNotificationStyle('silent')}
            >
              Silent
            </button>
          </div>
        </div>

        {notifStatus && <div className="settings-status">{notifStatus}</div>}

        <div className="settings-info-note">
          <InfoIcon />
          <span>
            Uses Firebase Cloud Messaging when configured. Keep notifications allowed for this site; on Android, set Chrome battery use to Unrestricted for best background delivery.
          </span>
        </div>
      </div>
        </div>
          </div>
        </div>
      </div>
    </div>
  );
}
