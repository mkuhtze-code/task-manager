'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { authedGet, authedSend } from '@/lib/authedFetch';
import { useTodayAuth } from '@/hooks/useTodayAuth';
import { WAIT_ROUTE_LABELS, WAIT_WEEKDAY_NAMES, WAIT_WINDOW_LABELS, WAIT_WINDOW_RANGE_LABELS, WAIT_WINDOW_SLOTS, type FollowUpKind, type PersonRouteTiming, type PersonWaitTiming, type PersonWindowTiming, type WaitKind, type WaitRoute, type WaitTiming, type WaitWindowSlot, type WaitingOnResult, type WaitingItem } from '@/lib/intelligence/waitingOn';

const KIND_LABELS: Record<WaitKind, string> = {
  quote: 'Quote',
  email: 'Email',
  team_task: 'Team task',
  meeting_ask: 'Meeting ask',
  other: 'Other',
};

const FOLLOW_UP_LABELS: Record<FollowUpKind, string> = {
  message: 'Message',
  email: 'Email draft',
  task: 'Task',
};

function plainError(raw: unknown, fallback: string): string {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) return fallback;
  if (/supabase|postgres|pgrst|row-level|jwt|stack|trace|violates|duplicate key|permission denied|\{|\}|<html/i.test(text)) return fallback;
  return text;
}

const dayCount = (days: number) => days === 1 ? '1 day' : `${days} days`;

function recentTimingText(timing: {
  source: WaitTiming['source'] | PersonWaitTiming['source'];
  overallNormalDays: number;
  recentNormalDays: number;
  recentSampleCount: number;
  recentUsed: boolean;
}): string {
  if (timing.source === 'override') return 'Your setting stays in use.';
  if (timing.recentSampleCount === 0 && timing.overallNormalDays === timing.recentNormalDays) {
    return `Recent normal matches overall (${dayCount(timing.recentNormalDays)}).`;
  }
  if (timing.overallNormalDays === timing.recentNormalDays) {
    return `Recent normal ${dayCount(timing.recentNormalDays)} matches overall ${dayCount(timing.overallNormalDays)}.`;
  }
  const base = `Recent normal ${dayCount(timing.recentNormalDays)} vs overall ${dayCount(timing.overallNormalDays)}.`;
  if (timing.recentUsed) return `${base} Recent waits clearly support the change.`;
  if (timing.recentSampleCount < 3) {
    return `${base} Only ${timing.recentSampleCount} recent ${timing.recentSampleCount === 1 ? 'wait' : 'waits'}; too little to change the normal.`;
  }
  return `${base} The difference is small, so the normal stays at ${dayCount(timing.overallNormalDays)}.`;
}

function personTimingText(timing: PersonWaitTiming): string {
  if (timing.source === 'override') {
    const learned = timing.sampleCount > 0
      ? ` Learned from ${timing.sampleCount} closed ${timing.sampleCount === 1 ? 'wait' : 'waits'} (range ${timing.rangeMinDays}–${timing.rangeMaxDays} days).`
      : '';
    return `Your setting for ${timing.name}: ${dayCount(timing.normalDays)}.${learned} ${recentTimingText(timing)}`;
  }
  if (timing.source === 'learned') {
    const own = timing.learnedDays != null && timing.learnedDays !== timing.normalDays
      ? ` Own overall typical ${dayCount(timing.learnedDays)}, blended with the kind time.`
      : '';
    return `Learned from ${timing.sampleCount} closed ${timing.sampleCount === 1 ? 'wait' : 'waits'}: ${dayCount(timing.normalDays)} normal.${own} Range ${timing.rangeMinDays}–${timing.rangeMaxDays} days.${timing.wideVariation ? ' Times vary widely.' : ''} ${recentTimingText(timing)}`;
  }
  const kindSource = timing.kindSource === 'default'
    ? 'default, stays quiet'
    : timing.kindSource === 'override'
      ? 'your kind setting'
      : 'learned kind time';
  const shortHistory = timing.sampleCount > 0
    ? ` Only ${timing.sampleCount} past ${timing.sampleCount === 1 ? 'wait' : 'waits'} for ${timing.name}; not enough for a personal time.`
    : ` No past waits for ${timing.name} yet.`;
  return `Falls back to kind time: ${dayCount(timing.normalDays)} (${kindSource}).${shortHistory} ${recentTimingText(timing)}`;
}

function routeHabitText(route: WaitRoute, name: string): string {
  if (route === 'email') return `${name} answers email, not tasks.`;
  if (route === 'task') return `${name} answers tasks, not email.`;
  if (route === 'call') return `${name} answers phone calls.`;
  return `${name} answers meetings.`;
}

function routePersonText(entry: PersonRouteTiming): string {
  if (!entry.route || entry.source === 'none') return `No route history yet for ${entry.name}.`;
  const label = WAIT_ROUTE_LABELS[entry.route];
  if (entry.source === 'override') return `Your route for ${entry.name}: ${label}.`;
  if (entry.source === 'learned') {
    return `Learned from ${entry.sampleCount} closed ${entry.sampleCount === 1 ? 'wait' : 'waits'}: ${label}. ${routeHabitText(entry.route, entry.name)}`;
  }
  return `Falls back to the kind route: ${label}. No clear route history for ${entry.name} yet.`;
}

function windowDayText(entry: Pick<PersonWindowTiming, 'weekday' | 'weekdaysOnly'>): string {
  if (entry.weekday != null) return WAIT_WEEKDAY_NAMES[entry.weekday];
  return entry.weekdaysOnly ? 'Weekdays' : 'Any day';
}

function windowPersonText(entry: PersonWindowTiming): string {
  if (!entry.slot || entry.source === 'none') return `No clear reply window yet for ${entry.name}.`;
  const window = `${windowDayText(entry)} ${WAIT_WINDOW_LABELS[entry.slot]} (${WAIT_WINDOW_RANGE_LABELS[entry.slot]} NZ time)`;
  if (entry.source === 'override') return `Your window for ${entry.name}: ${window}.`;
  if (entry.source === 'learned') {
    return `Learned from ${entry.sampleCount} closed ${entry.sampleCount === 1 ? 'wait' : 'waits'}: ${window}.`;
  }
  return `Falls back to the kind window: ${window}. No clear personal window for ${entry.name} yet.`;
}

function timingSourceText(timing: WaitTiming): string {
  if (timing.source === 'override') {
    const learned = timing.sampleCount > 0
      ? ` Learned from ${timing.sampleCount} closed ${timing.sampleCount === 1 ? 'wait' : 'waits'} (range ${timing.rangeMinDays}–${timing.rangeMaxDays} days).`
      : '';
    return `Your setting: ${dayCount(timing.normalDays)}.${learned}`;
  }
  if (timing.source === 'learned') {
    return `Learned from ${timing.sampleCount} closed ${timing.sampleCount === 1 ? 'wait' : 'waits'}: ${dayCount(timing.normalDays)} normal, range ${timing.rangeMinDays}–${timing.rangeMaxDays} days.${timing.wideVariation ? ' Times vary widely.' : ''} ${recentTimingText(timing)}`;
  }
  return `Default: ${dayCount(timing.normalDays)}. No closed history yet.`;
}

export default function WaitingPage() {
  const { session, authReady } = useTodayAuth({ returnPath: '/waiting' });
  const [data, setData] = useState<WaitingOnResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<WaitKind>('quote');
  const [waitingOn, setWaitingOn] = useState('');
  const [since, setSince] = useState('');
  const [followUpOn, setFollowUpOn] = useState('');
  const [followUpDefault, setFollowUpDefault] = useState<'' | FollowUpKind>('');
  const [note, setNote] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [timingDrafts, setTimingDrafts] = useState<Record<string, string>>({});
  const [timingBusy, setTimingBusy] = useState<string | null>(null);
  const [routeDrafts, setRouteDrafts] = useState<Record<string, string>>({});
  const [routeBusy, setRouteBusy] = useState<string | null>(null);
  const [windowWeekdayDrafts, setWindowWeekdayDrafts] = useState<Record<string, string>>({});
  const [windowSlotDrafts, setWindowSlotDrafts] = useState<Record<string, string>>({});
  const [windowBusy, setWindowBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await authedGet<{ waitingOn?: WaitingOnResult; error?: string }>('/api/waits');
    if (!result.ok || !result.data.waitingOn) {
      setError(plainError(result.data.error, 'Could not load waits. Try again.'));
      setLoading(false);
      return;
    }
    setData(result.data.waitingOn);
    setError(null);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!authReady) return;
    if (!session) {
      setLoading(false);
      return;
    }
    void load();
  }, [authReady, session, load]);

  async function addWait(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (!title.trim()) {
      setError('Say what is waiting.');
      return;
    }
    if (!waitingOn.trim()) {
      setError('Say who it waits on.');
      return;
    }
    setSaving(true);
    const result = await authedSend<{ error?: string; warnings?: string[] }>('/api/waits', 'POST', {
      title,
      kind,
      waitingOn,
      since: since || null,
      followUpOn: followUpOn || null,
      followUpDefault: followUpDefault || null,
      note: note || null,
    });
    setSaving(false);
    if (!result.ok) {
      setError(plainError(result.data.error, 'Could not save this wait. Try again.'));
      return;
    }
    setTitle('');
    setWaitingOn('');
    setSince('');
    setFollowUpOn('');
    setFollowUpDefault('');
    setNote('');
    setNotice(
      result.data.warnings?.length
        ? result.data.warnings.join(' ')
        : 'Wait saved.',
    );
    await load();
  }

  async function markDone(item: WaitingItem) {
    if (!item.recorded) return;
    setBusyId(item.id);
    setBusyAction('done');
    setError(null);
    const result = await authedSend<{ error?: string }>(`/api/waits/${encodeURIComponent(item.id)}`, 'PATCH', { resolved: true });
    setBusyId(null);
    setBusyAction(null);
    if (!result.ok) {
      setError(plainError(result.data.error, 'Could not close this wait. Try again.'));
      return;
    }
    await load();
  }

  async function recordQuoteOutcome(item: WaitingItem, outcome: 'accepted' | 'declined') {
    if (!item.recorded) return;
    setBusyId(item.id);
    setBusyAction(outcome);
    setError(null);
    const result = await authedSend<{ error?: string }>(`/api/waits/${encodeURIComponent(item.id)}`, 'PATCH', { outcome, confirmed: true });
    setBusyId(null);
    setBusyAction(null);
    if (!result.ok) {
      setError(plainError(result.data.error, 'Could not record the quote outcome. Try again.'));
      return;
    }
    await load();
  }

  async function addTask(item: WaitingItem) {
    setBusyId(item.id);
    setBusyAction('task');
    setError(null);
    const result = await authedSend<{ error?: string; task?: { id: string } }>(
      `/api/waits/${encodeURIComponent(item.id)}/confirm-follow-up`,
      'POST',
      { confirmed: true },
    );
    setBusyId(null);
    setBusyAction(null);
    if (!result.ok) {
      setError(plainError(result.data.error, 'Could not add the follow-up task. Try again.'));
      return;
    }
    setNotice('Follow-up task added.');
    await load();
  }

  async function saveTiming(kind: WaitKind, reset = false) {
    setError(null);
    setNotice(null);
    let normalDays: number | null = null;
    if (!reset) {
      const raw = (timingDrafts[kind] ?? '').trim();
      normalDays = Number(raw);
      if (!raw || !Number.isInteger(normalDays) || normalDays < 1 || normalDays > 365) {
        setError('Normal days must be a whole number from 1 to 365.');
        return;
      }
    }
    setTimingBusy(kind);
    const result = await authedSend<{ error?: string }>('/api/waits/timing', 'PATCH', {
      kind,
      normalDays,
    });
    setTimingBusy(null);
    if (!result.ok) {
      setError(plainError(result.data.error, 'Could not save this time. Try again.'));
      return;
    }
    setTimingDrafts((current) => ({ ...current, [kind]: '' }));
    setNotice(reset ? 'Timing reset to learned history.' : 'Normal time saved.');
    await load();
  }

  async function savePersonTiming(person: PersonWaitTiming, reset = false) {
    setError(null);
    setNotice(null);
    const draftKey = `person|${person.kind}|${person.key}`;
    let normalDays: number | null = null;
    if (!reset) {
      const raw = (timingDrafts[draftKey] ?? '').trim();
      normalDays = Number(raw);
      if (!raw || !Number.isInteger(normalDays) || normalDays < 1 || normalDays > 365) {
        setError('Normal days must be a whole number from 1 to 365.');
        return;
      }
    }
    setTimingBusy(draftKey);
    const result = await authedSend<{ error?: string }>('/api/waits/timing', 'PATCH', {
      kind: person.kind,
      personKey: person.key,
      personName: person.name,
      normalDays,
    });
    setTimingBusy(null);
    if (!result.ok) {
      setError(plainError(result.data.error, 'Could not save this time. Try again.'));
      return;
    }
    setTimingDrafts((current) => ({ ...current, [draftKey]: '' }));
    setNotice(reset ? `Timing for ${person.name} reset to learned history.` : `Normal time for ${person.name} saved.`);
    await load();
  }

  async function savePersonRoute(person: PersonWaitTiming, reset = false) {
    setError(null);
    setNotice(null);
    const draftKey = `route|${person.kind}|${person.key}`;
    const raw = reset ? null : routeDrafts[draftKey] ?? '';
    if (!reset && !raw) {
      setError('Choose a route first.');
      return;
    }
    if (raw && !(raw in WAIT_ROUTE_LABELS)) {
      setError('Choose email, task, phone call or meeting.');
      return;
    }
    setRouteBusy(draftKey);
    const result = await authedSend<{ error?: string }>('/api/waits/route', 'PATCH', {
      kind: person.kind,
      personKey: person.key,
      personName: person.name,
      route: raw,
    });
    setRouteBusy(null);
    if (!result.ok) {
      setError(plainError(result.data.error, 'Could not save this route. Try again.'));
      return;
    }
    setRouteDrafts((current) => ({ ...current, [draftKey]: '' }));
    setNotice(reset ? `Route for ${person.name} reset to learned history.` : `Route for ${person.name} saved.`);
    await load();
  }

  async function savePersonWindow(person: PersonWaitTiming, reset = false) {
    setError(null);
    setNotice(null);
    const draftKey = `window|${person.kind}|${person.key}`;
    const slotRaw = reset ? null : windowSlotDrafts[draftKey] ?? '';
    const weekdayRaw = windowWeekdayDrafts[draftKey] ?? '';
    if (!reset && !slotRaw) {
      setError('Choose a time of day first.');
      return;
    }
    if (slotRaw && !WAIT_WINDOW_SLOTS.includes(slotRaw as WaitWindowSlot)) {
      setError('Choose morning, afternoon, evening or night.');
      return;
    }
    const weekday = weekdayRaw === '' ? null : Number(weekdayRaw);
    setWindowBusy(draftKey);
    const result = await authedSend<{ error?: string }>('/api/waits/window', 'PATCH', {
      kind: person.kind,
      personKey: person.key,
      personName: person.name,
      weekday: reset ? null : weekday,
      slot: reset ? null : slotRaw,
    });
    setWindowBusy(null);
    if (!result.ok) {
      setError(plainError(result.data.error, 'Could not save this window. Try again.'));
      return;
    }
    setWindowWeekdayDrafts((current) => ({ ...current, [draftKey]: '' }));
    setWindowSlotDrafts((current) => ({ ...current, [draftKey]: '' }));
    setNotice(reset ? `Window for ${person.name} reset to learned history.` : `Window for ${person.name} saved.`);
    await load();
  }

  async function copyDraft(item: WaitingItem) {
    if (!item.followUp) return;
    const text = item.followUp.kind === 'email'
      ? `Subject: ${item.followUp.subject}\n\n${item.followUp.body}`
      : item.followUp.kind === 'message'
        ? item.followUp.text
        : item.followUp.kind === 'call'
          ? item.followUp.callText
          : item.followUp.kind === 'meeting'
            ? item.followUp.meetingText
            : item.followUp.taskText;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId((current) => current === item.id ? null : current), 2000);
    } catch {
      setError('Could not copy the draft. Select the text and copy it.');
    }
  }

  const routeByPersonKind = new Map(
    (data?.personRouteTiming ?? []).map((entry) => [`${entry.key}|${entry.kind}`, entry]),
  );
  const kindRouteByKind = new Map(
    (data?.routeTiming ?? []).map((entry) => [entry.kind, entry]),
  );
  const windowByPersonKind = new Map(
    (data?.personWindowTiming ?? []).map((entry) => [`${entry.key}|${entry.kind}`, entry]),
  );
  const kindWindowByKind = new Map(
    (data?.windowTiming ?? []).map((entry) => [entry.kind, entry]),
  );

  return (
    <main style={{ maxWidth: 860, margin: '0 auto', padding: '24px 16px 64px' }}>
      <header style={{ marginBottom: 20 }}>
        <h1 style={{ fontSize: 28, margin: '0 0 6px' }}>Waiting on</h1>
        <p style={{ margin: 0, opacity: 0.8 }}>
          Real waits only. Each line says what is waiting, who it waits on, since when, and the next quiet step.
        </p>
      </header>

      {!authReady || loading ? <p role="status">Loading waits…</p> : null}

      {authReady && !session ? <p>Sign in to see what is waiting.</p> : null}

      {error ? (
        <p role="alert" style={{ padding: '10px 12px', border: '1px solid #b91c1c', borderRadius: 8, marginBottom: 16 }}>
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" style={{ padding: '10px 12px', border: '1px solid #15803d', borderRadius: 8, marginBottom: 16 }}>
          {notice}
        </p>
      ) : null}

      {session && data ? (
        <>
          <section aria-label="Open waits" style={{ marginBottom: 28 }}>
            <p style={{ fontWeight: 600, margin: '0 0 12px' }}>{data.line}</p>
            {data.items.length === 0 ? (
              <p style={{ margin: 0, opacity: 0.8 }}>No waits are open. Record a wait below when you are waiting on a quote, email, task or answer.</p>
            ) : (
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 12 }}>
                {data.items.map((item) => (
                  <li key={item.id} style={{ border: '1px solid rgba(127,127,127,0.35)', borderRadius: 10, padding: 14 }}>
                    <p style={{ margin: '0 0 6px', fontWeight: 600 }}>{item.line}</p>
                    {item.note ? <p style={{ margin: '0 0 6px', opacity: 0.8 }}>{item.note}</p> : null}
                    {item.followUp ? (
                      <div style={{ marginTop: 10, padding: 10, borderRadius: 8, background: 'rgba(127,127,127,0.1)' }}>
                        <strong>{item.followUp.label}</strong>
                        {item.followUp.kind === 'email' ? (
                          <>
                            <p style={{ margin: '6px 0 4px' }}>Subject: {item.followUp.subject}</p>
                            <pre style={{ whiteSpace: 'pre-wrap', margin: '0 0 8px', fontFamily: 'inherit' }}>{item.followUp.body}</pre>
                          </>
                        ) : item.followUp.kind === 'message' ? (
                          <p style={{ margin: '6px 0 8px' }}>{item.followUp.text}</p>
                        ) : item.followUp.kind === 'call' ? (
                          <p style={{ margin: '6px 0 8px' }}>{item.followUp.callText}</p>
                        ) : item.followUp.kind === 'meeting' ? (
                          <p style={{ margin: '6px 0 8px' }}>{item.followUp.meetingText}</p>
                        ) : (
                          <p style={{ margin: '6px 0 8px' }}>{item.followUp.taskText}</p>
                        )}
                        <p style={{ margin: '0 0 8px', fontSize: 13, opacity: 0.8 }}>
                          Nothing is sent or created until you confirm.
                        </p>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          {item.followUp.kind === 'task' ? (
                            <button type="button" onClick={() => void addTask(item)} disabled={busyId === item.id}>
                              {busyId === item.id && busyAction === 'task' ? 'Adding…' : 'Add task'}
                            </button>
                          ) : (
                            <button type="button" onClick={() => void copyDraft(item)}>
                              {copiedId === item.id ? 'Copied' : item.followUp.kind === 'call' || item.followUp.kind === 'meeting' ? 'Copy suggestion' : 'Copy draft'}
                            </button>
                          )}
                        </div>
                      </div>
                    ) : null}
                    <div style={{ marginTop: 10, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                      {item.recorded ? (
                        <button type="button" onClick={() => void markDone(item)} disabled={busyId === item.id}>
                          {busyId === item.id ? 'Saving…' : 'Mark done'}
                        </button>
                      ) : (
                        <span style={{ fontSize: 13, opacity: 0.8 }}>
                          From team work. It closes when the work is done.
                        </span>
                      )}
                      {item.recorded && item.kind === 'quote' ? (
                        <>
                            <button type="button" onClick={() => void recordQuoteOutcome(item, 'accepted')} disabled={busyId === item.id}>
                            {busyId === item.id && busyAction === 'accepted' ? 'Saving…' : 'Quote accepted'}
                          </button>
                          <button type="button" onClick={() => void recordQuoteOutcome(item, 'declined')} disabled={busyId === item.id}>
                            {busyId === item.id && busyAction === 'declined' ? 'Saving…' : 'Quote declined'}
                          </button>
                        </>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {data.closed.length > 0 ? (
            <section aria-label="Closed waits" style={{ marginBottom: 28 }}>
              <h2 style={{ fontSize: 20, margin: '0 0 10px' }}>Closed from real evidence</h2>
              <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }}>
                {data.closed.map((item) => (
                  <li key={item.id} style={{ border: '1px solid rgba(127,127,127,0.25)', borderRadius: 8, padding: 10, opacity: 0.9 }}>
                    {item.line}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section aria-label="Follow-up timing" style={{ border: '1px solid rgba(127,127,127,0.35)', borderRadius: 10, padding: 16, marginBottom: 28 }}>
            <h2 style={{ fontSize: 20, margin: '0 0 4px' }}>Follow-up timing</h2>
            <p style={{ margin: '0 0 12px', opacity: 0.8 }}>
              Normal times come from your own closed waits. Recent waits count more, and the normal moves only when recent waits clearly agree. Set your own time for any kind.
            </p>
            <div style={{ display: 'grid', gap: 12 }}>
              {(data.timing ?? []).map((timing) => (
                <div key={timing.kind} style={{ borderTop: '1px solid rgba(127,127,127,0.2)', paddingTop: 10 }}>
                  <p style={{ margin: '0 0 6px', fontWeight: 600 }}>{timing.label}</p>
                  <p style={{ margin: '0 0 8px', opacity: 0.8 }}>{timingSourceText(timing)}</p>
                  <p style={{ margin: '0 0 8px', opacity: 0.8 }}>
                    {kindRouteByKind.get(timing.kind)?.route
                      ? `Route that closed waits like this: ${WAIT_ROUTE_LABELS[kindRouteByKind.get(timing.kind)!.route!]}.`
                      : 'No route history for this kind yet.'}
                  </p>
                  <p style={{ margin: '0 0 8px', opacity: 0.8 }}>
                    {(() => {
                      const entry = kindWindowByKind.get(timing.kind);
                      if (!entry?.slot) return 'No clear reply window for this kind yet.';
                      const day = entry.weekday != null ? WAIT_WEEKDAY_NAMES[entry.weekday] : entry.weekdaysOnly ? 'Weekdays' : 'Any day';
                      return `Reply window from ${entry.sampleCount} closed waits: ${day} ${WAIT_WINDOW_LABELS[entry.slot]} (${WAIT_WINDOW_RANGE_LABELS[entry.slot]} NZ time).`;
                    })()}
                  </p>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      Normal days
                      <input
                        type="number"
                        min={1}
                        max={365}
                        step={1}
                        aria-label={`Normal days for ${timing.label}`}
                        value={timingDrafts[timing.kind] ?? ''}
                        placeholder={String(timing.normalDays)}
                        onChange={(event) => setTimingDrafts((current) => ({ ...current, [timing.kind]: event.target.value }))}
                        style={{ width: 80 }}
                      />
                    </label>
                    <button type="button" onClick={() => void saveTiming(timing.kind)} disabled={timingBusy === timing.kind}>
                      {timingBusy === timing.kind ? 'Saving…' : 'Save time'}
                    </button>
                    {timing.source === 'override' ? (
                      <button type="button" onClick={() => void saveTiming(timing.kind, true)} disabled={timingBusy === timing.kind}>
                        Use learned
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
            {(data.personTiming ?? []).length > 0 ? (
              <div style={{ marginTop: 18 }}>
                <h3 style={{ fontSize: 17, margin: '0 0 4px' }}>People and clients</h3>
                <p style={{ margin: '0 0 10px', opacity: 0.8 }}>
                  Learned and set times for one person. With too little history, the kind time is used.
                </p>
                <div style={{ display: 'grid', gap: 12 }}>
                  {(data.personTiming ?? []).map((timing) => {
                    const draftKey = `person|${timing.kind}|${timing.key}`;
                    const routeDraftKey = `route|${timing.kind}|${timing.key}`;
                    const routeEntry = routeByPersonKind.get(`${timing.key}|${timing.kind}`);
                    const windowDraftKey = `window|${timing.kind}|${timing.key}`;
                    const windowEntry = windowByPersonKind.get(`${timing.key}|${timing.kind}`);
                    return (
                      <div key={draftKey} style={{ borderTop: '1px solid rgba(127,127,127,0.2)', paddingTop: 10 }}>
                        <p style={{ margin: '0 0 6px', fontWeight: 600 }}>{timing.name} · {timing.kindLabel}</p>
                        <p style={{ margin: '0 0 8px', opacity: 0.8 }}>{personTimingText(timing)}</p>
                        <p style={{ margin: '0 0 8px', opacity: 0.8 }}>
                          {routeEntry ? routePersonText(routeEntry) : `No route history yet for ${timing.name}.`}
                        </p>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
                          <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                            Route
                            <select
                              aria-label={`Route for ${timing.name} (${timing.kindLabel})`}
                              value={routeDrafts[routeDraftKey] ?? ''}
                              onChange={(event) => setRouteDrafts((current) => ({ ...current, [routeDraftKey]: event.target.value }))}
                            >
                              <option value="">Choose a route</option>
                              {(Object.keys(WAIT_ROUTE_LABELS) as WaitRoute[]).map((route) => (
                                <option key={route} value={route}>{WAIT_ROUTE_LABELS[route]}</option>
                              ))}
                            </select>
                          </label>
                          <button type="button" onClick={() => void savePersonRoute(timing)} disabled={routeBusy === routeDraftKey}>
                            {routeBusy === routeDraftKey ? 'Saving…' : 'Save route'}
                          </button>
                          {routeEntry?.source === 'override' ? (
                            <button type="button" onClick={() => void savePersonRoute(timing, true)} disabled={routeBusy === routeDraftKey}>
                              Use learned route
                            </button>
                          ) : null}
                        </div>
                        <p style={{ margin: '0 0 8px', opacity: 0.8 }}>
                          {windowEntry ? windowPersonText(windowEntry) : `No clear reply window yet for ${timing.name}.`}
                        </p>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
                          <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                            Day
                            <select
                              aria-label={`Window day for ${timing.name} (${timing.kindLabel})`}
                              value={windowWeekdayDrafts[windowDraftKey] ?? ''}
                              onChange={(event) => setWindowWeekdayDrafts((current) => ({ ...current, [windowDraftKey]: event.target.value }))}
                            >
                              <option value="">Any day</option>
                              {WAIT_WEEKDAY_NAMES.map((name, index) => (
                                <option key={name} value={String(index)}>{name}</option>
                              ))}
                            </select>
                          </label>
                          <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                            Time
                            <select
                              aria-label={`Window time for ${timing.name} (${timing.kindLabel})`}
                              value={windowSlotDrafts[windowDraftKey] ?? ''}
                              onChange={(event) => setWindowSlotDrafts((current) => ({ ...current, [windowDraftKey]: event.target.value }))}
                            >
                              <option value="">Choose a time</option>
                              {WAIT_WINDOW_SLOTS.map((slot) => (
                                <option key={slot} value={slot}>{slot[0].toUpperCase() + slot.slice(1)} ({WAIT_WINDOW_RANGE_LABELS[slot]})</option>
                              ))}
                            </select>
                          </label>
                          <button type="button" onClick={() => void savePersonWindow(timing)} disabled={windowBusy === windowDraftKey}>
                            {windowBusy === windowDraftKey ? 'Saving…' : 'Save window'}
                          </button>
                          {windowEntry?.source === 'override' ? (
                            <button type="button" onClick={() => void savePersonWindow(timing, true)} disabled={windowBusy === windowDraftKey}>
                              Use learned window
                            </button>
                          ) : null}
                        </div>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                          <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                            Normal days
                            <input
                              type="number"
                              min={1}
                              max={365}
                              step={1}
                              aria-label={`Normal days for ${timing.name} (${timing.kindLabel})`}
                              value={timingDrafts[draftKey] ?? ''}
                              placeholder={String(timing.normalDays)}
                              onChange={(event) => setTimingDrafts((current) => ({ ...current, [draftKey]: event.target.value }))}
                              style={{ width: 80 }}
                            />
                          </label>
                          <button type="button" onClick={() => void savePersonTiming(timing)} disabled={timingBusy === draftKey}>
                            {timingBusy === draftKey ? 'Saving…' : 'Save time'}
                          </button>
                          {timing.source === 'override' ? (
                            <button type="button" onClick={() => void savePersonTiming(timing, true)} disabled={timingBusy === draftKey}>
                              Use learned
                            </button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </section>

          <section aria-label="Record a wait" data-walkthrough="wait-add" style={{ border: '1px solid rgba(127,127,127,0.35)', borderRadius: 10, padding: 16 }}>
            <h2 style={{ fontSize: 20, margin: '0 0 4px' }}>Record a wait</h2>
            <p style={{ margin: '0 0 14px', opacity: 0.8 }}>
              Use this when the data does not hold the wait yet. Leave a date blank if there is none.
            </p>
            <form onSubmit={(event) => void addWait(event)} style={{ display: 'grid', gap: 12 }}>
              <label style={{ display: 'grid', gap: 4 }}>
                What is waiting
                <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} placeholder="Quote for Henderson" required />
              </label>
              <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
                <label style={{ display: 'grid', gap: 4 }}>
                  Type
                  <select value={kind} onChange={(event) => setKind(event.target.value as WaitKind)}>
                    {Object.entries(KIND_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <label style={{ display: 'grid', gap: 4 }}>
                  Waiting on
                  <input value={waitingOn} onChange={(event) => setWaitingOn(event.target.value)} maxLength={200} placeholder="Client name or team member" required />
                </label>
              </div>
              <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
                <label style={{ display: 'grid', gap: 4 }}>
                  Since (optional)
                  <input type="date" value={since} onChange={(event) => setSince(event.target.value)} />
                </label>
                <label style={{ display: 'grid', gap: 4 }}>
                  Follow-up date (optional)
                  <input type="date" value={followUpOn} onChange={(event) => setFollowUpOn(event.target.value)} />
                </label>
                <label style={{ display: 'grid', gap: 4 }}>
                  Follow-up as
                  <select value={followUpDefault} onChange={(event) => setFollowUpDefault(event.target.value as '' | FollowUpKind)}>
                    <option value="">Automatic by type</option>
                    {Object.entries(FOLLOW_UP_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
              </div>
              <p style={{ margin: 0, fontSize: 13, opacity: 0.8 }}>
                With no follow-up date, no follow-up is suggested. No time limit is guessed.
              </p>
              <label style={{ display: 'grid', gap: 4 }}>
                Note (optional)
                <textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={1000} rows={2} />
              </label>
              <div>
                <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save wait'}</button>
              </div>
            </form>
          </section>
        </>
      ) : null}
    </main>
  );
}
