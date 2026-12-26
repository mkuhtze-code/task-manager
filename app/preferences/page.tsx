'use client';

import './preferences.css';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { apiUrl, authedFetch } from '@/lib/authedFetch';
import { registerWebPushSubscription } from '@/lib/fcm/client';
import AppHeader from '@/components/AppHeader';
import Link from 'next/link';
import { useEntitlements } from '@/hooks/useEntitlements';
import { normalizeTimeString, settingsFromRow, NOTIFICATION_SETTINGS_COLUMNS } from '@/lib/notifications/settings';
import LocationAutocomplete from '@/components/LocationAutocomplete';
import SavedPlacesPanel from '@/components/SavedPlacesPanel';
import LearnedCapturePanel from '@/components/LearnedCapturePanel';
import NextTaskRulesPanel from '@/components/NextTaskRulesPanel';
import type { MeetingExportPreferences } from '@/lib/meetingExport';
import { DEFAULT_MEETING_EXPORT_PREFS, normalizeMeetingExportPrefs } from '@/lib/meetingExport';
import type { SequentialFitEodPolicy } from '@/lib/today/sequentialFit';
import { describeCalendarSync } from '@/lib/calendar/recovery';
import { describeOnboardingAnswers, sanitizeOnboardingAnswers } from '@/lib/onboardingAnswers';
import { ShimmerText } from '@/lib/ui/motion';
import { getOnboardingDefaults } from '@/lib/onboardingDefaults';
import { requestConfirm } from '@/lib/ui/confirm';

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
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.75" />
      <path d="M12 11v5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      <circle cx="12" cy="8" r="1.1" fill="currentColor" />
    </svg>
  );
}

function PreferenceSwitch({
  label,
  checked,
  onChange,
  onLabel,
  offLabel,
  description,
  disabled = false,
}: {
  label: string;
  checked: boolean;
  onChange: () => void;
  onLabel: string;
  offLabel: string;
  description?: string;
  disabled?: boolean;
}) {
  return (
    <div className="prefs-switch-item">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={`${label}: ${checked ? onLabel : offLabel}`}
        className="settings-check-row prefs-switch-row"
        onClick={onChange}
        disabled={disabled}
      >
        <span className="settings-check-label">{label}</span>
        <span className="prefs-switch-state" aria-hidden="true">{checked ? onLabel : offLabel}</span>
        <span className="prefs-switch" aria-hidden="true">
          <span className="prefs-switch-thumb" />
        </span>
      </button>
      {description ? <p className="settings-hint">{description}</p> : null}
    </div>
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
  const [notifyTasks, setNotifyTasks] = useState(true);
  const [notifyMeetings, setNotifyMeetings] = useState(true);
  const [notifyIncoming, setNotifyIncoming] = useState(true);
  const [notifyDailyPlan, setNotifyDailyPlan] = useState(true);
  const [quietHoursEnabled, setQuietHoursEnabled] = useState(true);
  const [quietStart, setQuietStart] = useState('21:00');
  const [quietEnd, setQuietEnd] = useState('07:00');
  const [dailyPlanTime, setDailyPlanTime] = useState('08:00');
  const [taskReminderTime, setTaskReminderTime] = useState('09:00');
  const [meetingReminderMins, setMeetingReminderMins] = useState(15);
  const [savedMsg, setSavedMsg] = useState('');
  const [workSaving, setWorkSaving] = useState(false);
  const [themeMsg, setThemeMsg] = useState('');
  const [exportPrefsSaving, setExportPrefsSaving] = useState(false);
  const [setupLines, setSetupLines] = useState<string[]>([]);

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

  async function loadNotificationPreferences(userId: string) {
    // Loaded separately so an older database without the notification columns
    // keeps working with the defaults instead of failing the whole screen.
    const { data, error } = await supabase
      .from('user_settings')
      .select(NOTIFICATION_SETTINGS_COLUMNS)
      .eq('user_id', userId)
      .maybeSingle();
    if (error || !data) return;
    const s = settingsFromRow(data as Record<string, unknown>);
    setNotifyTasks(s.tasks);
    setNotifyMeetings(s.meetings);
    setNotifyIncoming(s.incoming);
    setNotifyDailyPlan(s.dailyPlan);
    setQuietHoursEnabled(s.quietHoursEnabled);
    setQuietStart(s.quietStart);
    setQuietEnd(s.quietEnd);
    setDailyPlanTime(s.dailyPlanTime);
    setTaskReminderTime(s.taskReminderTime);
    setMeetingReminderMins(s.meetingReminderMins);
    setNotificationStyle(s.notificationStyle);
  }

  async function loadSettings() {
    const userId = session.user.id;
    const { data: settings } = await supabase
      .from('user_settings')
      .select('work_start, work_end, work_days, work_location_preferences, notification_style, sort_mode, today_fit_eod_policy, theme, home_location_text, home_lat, home_lng, work_location_text, work_lat, work_lng, meeting_export_prefs, onboarding_answers, role, work_type, carry_style, day_shape, jobs_emphasis, travel_emphasis, meetings_emphasis')
      .eq('user_id', userId)
      .maybeSingle();
    if (settings) {
      setExportPrefs(normalizeMeetingExportPrefs(settings.meeting_export_prefs));
      const savedAnswers = sanitizeOnboardingAnswers(settings.onboarding_answers);
      if (savedAnswers) {
        const defaults = getOnboardingDefaults(savedAnswers);
        setSetupLines([
          ...describeOnboardingAnswers(savedAnswers).slice(0, 2),
          ...defaults.summaryLines,
        ]);
      } else {
        setSetupLines([]);
      }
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
      await loadNotificationPreferences(userId);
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

    if (error) {
      console.error('Could not save preferences', error);
      return 'Could not save. Check your connection and try again.';
    }
    if (!data) return 'Could not confirm the save. Check your connection and try again.';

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
      if (!matches) {
        console.error('Preference save did not match', key);
        return 'Could not confirm the save. Check your connection and try again.';
      }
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
        setCalendarListMsg('Could not load calendars. Refresh and try again.');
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
        setCalendarListMsg('Could not update calendars. Try again.');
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
          'Calendar choice saved, but syncing changes failed. Try again shortly.';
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
      setCalendarMessage('Could not start connecting your calendar. Please try again.');
      setConnecting(false);
    } catch {
      setCalendarMessage('Could not start connecting your calendar. Please try again.');
      setConnecting(false);
    }
  }

  async function disconnectCalendar() {
    if (!(await requestConfirm({ message: 'Disconnect Microsoft Calendar? External commitments from it will stop appearing in Today.', title: 'Disconnect Microsoft Calendar', confirmLabel: 'Disconnect', cancelLabel: 'Keep it' }))) return;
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
        setCalendarMessage('Could not disconnect the calendar. Try again.');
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
        setCalendarMessage('Could not sync the calendar. Try again shortly.');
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
    setWorkSaving(true);
    setSavedMsg('Saving…');
    const error = await persistUserSettings({
      work_start: nextWorkHours.workStart,
      work_end: nextWorkHours.workEnd,
      work_days: nextWorkHours.workDays,
      work_location_preferences: workLocationPreferences,
    });
    setWorkSaving(false);

    if (error) {
      setSavedMsg(error);
      setTimeout(() => setSavedMsg(''), 4000);
      return;
    }

    // Saving is only complete once the active app has been told to replace its
    // cached work-window values. Today listens and recomputes capacity/routes.
    window.dispatchEvent(new CustomEvent('dokkit:work-hours-changed', {
      detail: nextWorkHours,
    }));
    setSavedMsg('Saved');
    setTimeout(() => setSavedMsg(''), 2500);
  }

  async function saveSortMode(mode: SortMode) {
    const previous = sortMode;
    setSortMode(mode);
    setSortSavedMsg('Saving…');
    const error = await persistUserSettings({ sort_mode: mode });
    if (error) {
      setSortMode(previous);
      setSortSavedMsg(error);
      setTimeout(() => setSortSavedMsg(''), 4000);
      return;
    }
    setSortSavedMsg('Saved');
    setTimeout(() => setSortSavedMsg(''), 2500);
  }

  async function saveTodayFitEodPolicy(policy: SequentialFitEodPolicy) {
    const previous = todayFitEodPolicy;
    setTodayFitEodPolicy(policy);
    setTodayFitSavedMsg('Saving…');
    const error = await persistUserSettings({ today_fit_eod_policy: policy });
    if (error) {
      setTodayFitEodPolicy(previous);
      setTodayFitSavedMsg(error);
      setTimeout(() => setTodayFitSavedMsg(''), 4000);
      return;
    }
    window.dispatchEvent(new CustomEvent('dokkit:today-fit-policy-changed', { detail: policy }));
    setTodayFitSavedMsg('Saved');
    setTimeout(() => setTodayFitSavedMsg(''), 2500);
  }

  async function saveNotificationStyle(style: 'default' | 'silent') {
    const previous = notificationStyle;
    setNotificationStyle(style);
    setNotifStatus('Saving…');
    const error = await persistUserSettings({ notification_style: style });
    if (error) {
      setNotificationStyle(previous);
      setNotifStatus(error);
      setTimeout(() => setNotifStatus(''), 4000);
      return;
    }
    setNotifStatus('Saved');
    setTimeout(() => setNotifStatus(''), 2500);
  }

  async function saveNotificationFields(patch: Record<string, any>): Promise<string | null> {
    const userId = session?.user?.id;
    if (!userId) return 'Please sign in again before saving preferences.';
    const { error } = await supabase
      .from('user_settings')
      .upsert({ user_id: userId, ...patch, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
    if (error) {
      console.error('Could not save notification preferences', error);
      return 'Could not save. Check your connection and try again.';
    }
    return null;
  }

  function showNotifResult(error: string | null) {
    if (error) {
      setNotifStatus(error);
      setTimeout(() => setNotifStatus(''), 4000);
      return;
    }
    setNotifStatus('Saved');
    setTimeout(() => setNotifStatus(''), 2500);
  }

  async function saveNotifSwitch(
    setter: (value: boolean) => void,
    previous: boolean,
    field: string,
    next: boolean
  ) {
    setter(next);
    setNotifStatus('Saving…');
    const error = await saveNotificationFields({ [field]: next });
    if (error) setter(previous);
    showNotifResult(error);
  }

  async function saveNotifTime(
    setter: (value: string) => void,
    previous: string,
    field: string,
    raw: string
  ) {
    const next = normalizeTimeString(raw);
    if (!next || next === previous) return;
    setter(next);
    setNotifStatus('Saving…');
    const error = await saveNotificationFields({ [field]: next });
    if (error) setter(previous);
    showNotifResult(error);
  }

  async function saveMeetingLead(next: number) {
    const previous = meetingReminderMins;
    setMeetingReminderMins(next);
    setNotifStatus('Saving…');
    const error = await saveNotificationFields({ meeting_reminder_mins: next });
    if (error) setMeetingReminderMins(previous);
    showNotifResult(error);
  }

  async function saveTheme(next: Theme) {
    const previous = theme;
    setTheme(next);
    applyTheme(next);
    setThemeMsg('Saving…');
    const error = await persistUserSettings({ theme: next });
    if (error) {
      setTheme(previous);
      applyTheme(previous);
      setThemeMsg(error);
      setTimeout(() => setThemeMsg(''), 4000);
      return;
    }
    setThemeMsg('Saved');
    setTimeout(() => setThemeMsg(''), 2500);
  }

  async function saveExportPrefs(next: MeetingExportPreferences) {
    const previous = exportPrefs;
    setExportPrefs(next);
    setExportPrefsSaving(true);
    setExportPrefsMsg('Saving…');
    const error = await persistUserSettings({ meeting_export_prefs: next });
    setExportPrefsSaving(false);
    if (error) {
      setExportPrefs(previous);
      setExportPrefsMsg(error);
      setTimeout(() => setExportPrefsMsg(''), 4000);
      return;
    }
    setExportPrefsMsg('Saved');
    setTimeout(() => setExportPrefsMsg(''), 2500);
  }

  function toggleExportPref(key: keyof MeetingExportPreferences) {
    if (typeof exportPrefs[key] !== 'boolean') return;
    void saveExportPrefs({ ...exportPrefs, [key]: !exportPrefs[key] });
  }

  async function saveHomeWork() {
    setPlacesSaving(true);
    setPlacesSavedMsg('Saving…');
    const error = await persistUserSettings({
      home_location_text: homeLocation || null,
      home_lat: homeCoords?.lat ?? null,
      home_lng: homeCoords?.lng ?? null,
      work_location_text: workLocation || null,
      work_lat: workCoords?.lat ?? null,
      work_lng: workCoords?.lng ?? null,
    });
    setPlacesSaving(false);
    setPlacesSavedMsg(error || 'Saved');
    setTimeout(() => setPlacesSavedMsg(''), error ? 4000 : 2500);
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
            'Notifications are not set up yet. Ask support to finish setup.',
          'service-worker-unavailable':
            'Service worker failed to start. Refresh and try again.',
          unsupported: 'Push is not supported in this browser.',
          'token-unavailable':
            'Could not get a push token. Try again, or check that notifications are allowed.',
          'api-error': 'Could not register this device. Try again.',
        };
        setNotifStatus(hints[result.reason] || 'Could not enable notifications. Try again.');
        return;
      }

      setNotifStatus('Notifications enabled.');
    } catch (e: unknown) {
      console.error('Could not enable notifications', e);
      setNotifStatus('Could not turn on notifications. Check your browser settings and try again.');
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
      await res.json().catch(() => ({}));
      setNotifStatus(res.ok ? 'Test notification sent. Check your phone.' : 'Couldn’t send the test notification. Check your connection and try again.');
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
        <AppHeader title="Preferences" utilityDoneHref="/" utilityDoneLabel="Close" />
        <p className="settings-help prefs-signin">Sign in on the main page first.</p>
      </div>
    );
  }

  return (
    <div className="app-shell prefs-page">
      <AppHeader title="Preferences" utilityDoneHref="/" utilityDoneLabel="Close" />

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
          <p className="settings-help">
            Close returns to Today. Work hours and Home &amp; work save only when you choose Save.
            Other settings save when you change them. If a save fails, the setting returns to its last saved value.
          </p>
        </header>

        <div className="prefs-layout">
          <nav className="prefs-nav" aria-label="Preferences sections">
            <span className="prefs-nav__label">Settings</span>
            {setupLines.length ? <a href="#prefs-setup">Your setup</a> : null}
            <a href="#prefs-look">Appearance</a>
            <a href="#prefs-day">Work pattern</a>
            <a href="#prefs-today">Today behavior</a>
            <a href="#prefs-meetings">Meetings &amp; calendar</a>
            <a href="#prefs-places">Saved places</a>
            <a href="#prefs-alerts">Notifications</a>
          </nav>
          <div className="prefs-content">
        {setupLines.length ? (
          <div className="prefs-section" id="prefs-setup">
            <div className="prefs-section-label">Your setup</div>
            <div className="settings-panel">
              <div className="settings-panel-title">From your first setup</div>
              <ul className="prefs-setup-list">
                {setupLines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <p className="settings-help">
                These set your starting order and estimates. Dokkit learns from how you work after this.
              </p>
            </div>
          </div>
        ) : null}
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
        {themeMsg && <div className="settings-status" role={/^Could/.test(themeMsg) ? 'alert' : 'status'}>{themeMsg === 'Saving…' ? <ShimmerText>Saving…</ShimmerText> : themeMsg}</div>}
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
                className="motion-select-morph"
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
          <button className="btn btn-ghost" onClick={() => void saveWorkHours()} disabled={workSaving}>
            {workSaving ? <ShimmerText>Saving…</ShimmerText> : 'Save work hours'}
          </button>
          {savedMsg && <span className="settings-saved" role={/^Could|^Please/.test(savedMsg) ? 'alert' : 'status'}>{savedMsg === 'Saving…' ? <ShimmerText>Saving…</ShimmerText> : savedMsg}</span>}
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
          <button className="btn btn-ghost" onClick={() => void saveHomeWork()} disabled={placesSaving}>
            {placesSaving ? <ShimmerText>Saving…</ShimmerText> : 'Save home and work'}
          </button>
          {placesSavedMsg && <span className="settings-saved" role={/^Could/.test(placesSavedMsg) ? 'alert' : 'status'}>{placesSavedMsg === 'Saving…' ? <ShimmerText>Saving…</ShimmerText> : placesSavedMsg}</span>}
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
        {sortSavedMsg && <span className="settings-saved" role={/^Could/.test(sortSavedMsg) ? 'alert' : 'status'}>{sortSavedMsg === 'Saving…' ? <ShimmerText>Saving…</ShimmerText> : sortSavedMsg}</span>}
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
        {todayFitSavedMsg && <span className="settings-saved" role={/^Could/.test(todayFitSavedMsg) ? 'alert' : 'status'}>{todayFitSavedMsg === 'Saving…' ? <ShimmerText>Saving…</ShimmerText> : todayFitSavedMsg}</span>}
      </div>
        </div>

        <div className="prefs-section" id="prefs-meetings">
          <div className="prefs-section-label">Meetings</div>
          {!entitlements.canUseMeetings ? (
            <div className="settings-panel">
              <p className="prefs-plan-note">
                Meeting export defaults are available on the Dokkit plan
                ($12 NZD/month with a 14 day free trial, or $99 NZD/year).{' '}
                <Link href="/account/billing">See plans</Link>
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
        <div className="settings-check-list prefs-switch-list">
          {([
            { key: 'includeParticipants', label: 'Participants', desc: 'Names and attendance go in the export.' },
            { key: 'includeObservations', label: 'Observations', desc: 'Notes and photos captured during the meeting.' },
            { key: 'includeDecisions', label: 'Decisions', desc: 'What the meeting agreed.' },
            { key: 'includeActions', label: 'Actions', desc: 'Follow-up tasks from the meeting.' },
            { key: 'includeNotes', label: 'Notes (raw capture)', desc: 'The original captured words.' },
            { key: 'includePhotos', label: 'Photos', desc: 'Meeting photos stored with the record.' },
            { key: 'includeAudio', label: 'Voice notes', desc: 'Recorded audio, with or without a transcript.' },
          ] as { key: keyof MeetingExportPreferences; label: string; desc: string }[]).map((row) => (
            <PreferenceSwitch
              key={row.key}
              label={row.label}
              onLabel="In exports"
              offLabel="Not in exports"
              description={row.desc}
              checked={Boolean(exportPrefs[row.key])}
              disabled={exportPrefsSaving}
              onChange={() => toggleExportPref(row.key)}
            />
          ))}
        </div>

        <span className="settings-label">Transcripts</span>
        <PreferenceSwitch
          label="Transcribe voice notes in exports"
          onLabel="Transcript included"
          offLabel="Transcript left out"
          description="No transcription service is connected yet. Voice notes still export without a transcript."
          checked={Boolean(exportPrefs.transcribe)}
          disabled={exportPrefsSaving}
          onChange={() => toggleExportPref('transcribe')}
        />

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

        {exportPrefsMsg && <span className="settings-saved" role={/^Could/.test(exportPrefsMsg) ? 'alert' : 'status'}>{exportPrefsMsg === 'Saving…' ? <ShimmerText>Saving…</ShimmerText> : exportPrefsMsg}</span>}
            </div>
          )}
        </div>

      <div className="settings-panel">
        <div className="settings-panel-title">Calendar</div>
        <p className="settings-help">
          Google Calendar, Outlook and read-only .ics feeds now live in Connections.
          Connect an account, choose which calendars count in Today, and review changes before they touch Dokkit meetings.
        </p>
        <Link className="btn btn-steel" href="/connections#calendar">Open calendar connections</Link>
      </div>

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
          <button className="btn btn-ghost" onClick={sendTestNotification}>Send test</button>
        </div>

        <div className="settings-row">
          <span className="settings-label">Notification style</span>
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

        <div className="prefs-subhead">What to send</div>
        <div className="settings-check-list prefs-switch-list">
          <PreferenceSwitch
            label="Tasks"
            checked={notifyTasks}
            onLabel="On"
            offLabel="Off"
            description="Tasks due today, overdue, or planned for a time."
            onChange={() => saveNotifSwitch(setNotifyTasks, notifyTasks, 'notify_tasks', !notifyTasks)}
          />
          <PreferenceSwitch
            label="Meetings"
            checked={notifyMeetings}
            onLabel="On"
            offLabel="Off"
            description="A short reminder before a meeting starts."
            onChange={() => saveNotifSwitch(setNotifyMeetings, notifyMeetings, 'notify_meetings', !notifyMeetings)}
          />
          <PreferenceSwitch
            label="Incoming work"
            checked={notifyIncoming}
            onLabel="On"
            offLabel="Off"
            description="Work a teammate shares with you."
            onChange={() => saveNotifSwitch(setNotifyIncoming, notifyIncoming, 'notify_incoming', !notifyIncoming)}
          />
          <PreferenceSwitch
            label="Morning plan"
            checked={notifyDailyPlan}
            onLabel="On"
            offLabel="Off"
            description="One short look at the day."
            onChange={() => saveNotifSwitch(setNotifyDailyPlan, notifyDailyPlan, 'notify_daily_plan', !notifyDailyPlan)}
          />
        </div>

        <div className="prefs-subhead">When to send</div>
        <div className="prefs-alert-times">
          <label className="prefs-alert-time">
            <span className="settings-label">Morning plan</span>
            <input
              type="time"
              className="ux-field-control"
              value={dailyPlanTime}
              disabled={!notifyDailyPlan}
              onChange={(e) => saveNotifTime(setDailyPlanTime, dailyPlanTime, 'daily_plan_time', e.target.value)}
            />
          </label>
          <label className="prefs-alert-time">
            <span className="settings-label">Task reminders</span>
            <input
              type="time"
              className="ux-field-control"
              value={taskReminderTime}
              disabled={!notifyTasks}
              onChange={(e) => saveNotifTime(setTaskReminderTime, taskReminderTime, 'task_reminder_time', e.target.value)}
            />
          </label>
        </div>
        <p className="settings-hint">Task reminders is the time used for tasks due today or overdue that have no time of their own.</p>

        <div className="settings-row">
          <span className="settings-label">Meeting reminder</span>
          <div className="segmented prefs-lead-segmented" role="group" aria-label="Meeting reminder lead time">
            {[
              { value: 5, label: '5m' },
              { value: 15, label: '15m' },
              { value: 30, label: '30m' },
              { value: 60, label: '1h' },
            ].map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={meetingReminderMins === opt.value ? 'segmented-btn active' : 'segmented-btn'}
                aria-pressed={meetingReminderMins === opt.value}
                disabled={!notifyMeetings}
                onClick={() => saveMeetingLead(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="prefs-subhead">Quiet hours</div>
        <div className="prefs-switch-list">
          <PreferenceSwitch
            label="Quiet hours"
            checked={quietHoursEnabled}
            onLabel="On"
            offLabel="Off"
            description="No alerts during this window. Morning reminders pick up anything still open."
            onChange={() => saveNotifSwitch(setQuietHoursEnabled, quietHoursEnabled, 'quiet_hours_enabled', !quietHoursEnabled)}
          />
        </div>
        {quietHoursEnabled && (
          <div className="prefs-alert-times">
            <label className="prefs-alert-time">
              <span className="settings-label">From</span>
              <input
                type="time"
                className="ux-field-control"
                value={quietStart}
                onChange={(e) => saveNotifTime(setQuietStart, quietStart, 'quiet_start', e.target.value)}
              />
            </label>
            <label className="prefs-alert-time">
              <span className="settings-label">To</span>
              <input
                type="time"
                className="ux-field-control"
                value={quietEnd}
                onChange={(e) => saveNotifTime(setQuietEnd, quietEnd, 'quiet_end', e.target.value)}
              />
            </label>
          </div>
        )}

        {notifStatus && <div className="settings-status" role={/^Could|^Permission|^Notifications are not|^Service workers|^Something/.test(notifStatus) ? 'alert' : 'status'}>{notifStatus === 'Saving…' ? <ShimmerText>Saving…</ShimmerText> : notifStatus}</div>}

        <div className="settings-info-note">
          <InfoIcon />
          <span>
            Uses Firebase Cloud Messaging when configured. The Android app reads these same switches and times. Keep notifications allowed for this site; on Android, set Chrome battery use to Unrestricted for best background delivery.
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
