'use client';

/**
 * Fast calendar entry.
 *
 * A meeting or event is the same Dokkit meeting record that Today and Meetings
 * show. It goes through the existing /api/meetings route. A task hands off to
 * the shared capture sheet with the viewed day already set.
 */

import { useEffect, useMemo, useState } from 'react';
import { authedSend } from '@/lib/authedFetch';
import type { CalendarLensItem } from '@/lib/calendar/lens';
import { addDays, dateKey, parseDateKey } from '@/lib/calendar/grid';
import { MagneticButton, StateSwap, celebrateSuccess, useErrorShake, useMotionDismiss, useMotionOrigin } from '@/lib/ui/motion';

type JobOption = { id: string; name: string };

const KIND_OPTIONS = [
  { value: 'meeting', label: 'Meeting' },
  { value: 'event', label: 'Event' },
  { value: 'appointment', label: 'Appointment' },
  { value: 'inspection', label: 'Site visit' },
  { value: 'call', label: 'Call' },
];

function plainEntryError(error: unknown, fallback: string): string {
  const text = error instanceof Error ? error.message.trim() : typeof error === 'string' ? error.trim() : '';
  if (!text) return fallback;
  if (/supabase|postgres|pgrst|row-level|jwt|stack|trace|violates|duplicate key|permission denied|\{|\}|<html|\b[45]\d\d\b/i.test(text)) return fallback;
  return text;
}

function timeValueToMins(value: string): number {
  const [hour, minute] = value.split(':').map(Number);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return 9 * 60;
  return Math.max(0, Math.min(23 * 60 + 59, hour * 60 + minute));
}

function minsToTimeValue(mins: number): string {
  const safe = Math.max(0, Math.min(23 * 60 + 59, Math.round(mins)));
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
}

function defaultStartTime(dayKey: string, now = new Date()): string {
  if (dayKey !== dateKey(now)) return '09:00';
  const next = Math.ceil((now.getHours() * 60 + now.getMinutes() + 15) / 15) * 15;
  return minsToTimeValue(Math.min(Math.max(next, 7 * 60), 21 * 60));
}

function nextFreeMins(dayKey: string, startMins: number, durationMins: number, items: CalendarLensItem[]): number {
  const day = parseDateKey(dayKey);
  const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
  const dayEnd = addDays(day, 1).getTime();
  const busy = items
    .filter((item) => item.kind === 'block' && !item.allDay)
    .map((item) => ({
      start: Math.max(item.startAt.getTime(), dayStart),
      end: Math.min(item.endAt.getTime(), dayEnd),
    }))
    .filter((slot) => slot.end > slot.start)
    .sort((a, b) => a.start - b.start);
  let candidate = startMins;
  while (candidate + durationMins <= 24 * 60) {
    const startMs = dayStart + candidate * 60_000;
    const endMs = startMs + durationMins * 60_000;
    const hit = busy.find((slot) => startMs < slot.end && endMs > slot.start);
    if (!hit) return candidate;
    candidate = Math.ceil((hit.end - dayStart) / 60_000 / 15) * 15;
  }
  return startMins;
}

export default function CalendarEntrySheet({
  open,
  dayKey,
  dayItems,
  jobs,
  onClose,
  onCreated,
  onChooseTask,
}: {
  open: boolean;
  dayKey: string;
  dayItems: CalendarLensItem[];
  jobs: JobOption[];
  onClose: () => void;
  onCreated: (meeting: Record<string, unknown>) => void;
  onChooseTask: (dayKey: string) => void;
}) {
  const [mode, setMode] = useState<'meeting' | 'task'>('meeting');
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('meeting');
  const [dateValue, setDateValue] = useState(dayKey);
  const [startValue, setStartValue] = useState(() => defaultStartTime(dayKey));
  const [duration, setDuration] = useState('60');
  const [place, setPlace] = useState('');
  const [notes, setNotes] = useState('');
  const [people, setPeople] = useState('');
  const [jobId, setJobId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errorShake = useErrorShake(error);
  const [conflicts, setConflicts] = useState<string[]>([]);
  const { closing, close } = useMotionDismiss(onClose);
  const { ref: sheetRef, style: sheetStyle } = useMotionOrigin<HTMLDivElement>(undefined, open || closing);

  useEffect(() => {
    if (!open) return;
    setMode('meeting');
    setTitle('');
    setKind('meeting');
    setDateValue(dayKey);
    setStartValue(defaultStartTime(dayKey));
    setDuration('60');
    setPlace('');
    setNotes('');
    setPeople('');
    setJobId('');
    setSaving(false);
    setError(null);
    setConflicts([]);
  }, [open, dayKey]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);

  const selectedDayItems = useMemo(
    () => (dateValue === dayKey ? dayItems : []),
    [dateValue, dayKey, dayItems],
  );

  if (!open && !closing) return null;

  async function submit() {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('Give the meeting or event a name.');
      return;
    }
    const mins = Number(duration);
    if (!Number.isFinite(mins) || mins < 5 || mins > 1440) {
      setError('Duration must be between 5 and 1440 minutes.');
      return;
    }
    if (!dateValue || !startValue) {
      setError('Choose a day and a start time.');
      return;
    }
    const [year, month, day] = dateValue.split('-').map(Number);
    const startMins = timeValueToMins(startValue);
    const start = new Date(year, month - 1, day, Math.floor(startMins / 60), startMins % 60, 0, 0);
    if (Number.isNaN(start.getTime())) {
      setError('Choose a valid day and time.');
      return;
    }
    setSaving(true);
    setError(null);
    setConflicts([]);
    try {
      const result = await authedSend<{
        id?: string;
        error?: string;
        overlaps?: Array<{ title?: string }>;
        warning?: string;
        [key: string]: unknown;
      }>('/api/meetings', 'POST', {
        text: cleanTitle,
        kind,
        status: 'scheduled',
        startTime: start.toISOString(),
        durationMins: Math.round(mins),
        locationText: place.trim() || null,
        notes: notes.trim() || null,
        jobId: jobId || null,
        participants: people
          .split(',')
          .map((name) => name.trim())
          .filter(Boolean),
      });
      if (!result.ok) {
        setError(plainEntryError(result.data.error, 'Could not save the meeting. Check the details and try again.'));
        setConflicts((result.data.overlaps ?? []).map((item) => item.title ?? 'Meeting'));
        return;
      }
      celebrateSuccess();
      onCreated({
        id: result.data.id,
        text: cleanTitle,
        kind,
        status: 'scheduled',
        start_time: start.toISOString(),
        duration_mins: Math.round(mins),
        location_text: place.trim() || null,
        notes: notes.trim() || null,
        job_id: jobId || null,
        source: 'manual',
        people: people.split(',').map((name) => name.trim()).filter(Boolean),
        updated_at: typeof result.data.updated_at === 'string' ? result.data.updated_at : new Date().toISOString(),
      });
    } finally {
      setSaving(false);
    }
  }

  function pickNextFree() {
    const mins = Number(duration);
    const durationMins = Number.isFinite(mins) && mins > 0 ? Math.round(mins) : 60;
    const next = nextFreeMins(dateValue, timeValueToMins(startValue), durationMins, selectedDayItems);
    setStartValue(minsToTimeValue(next));
    setError(null);
    setConflicts([]);
  }

  return (
    <div className="calendar-entry" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) close();
    }}>
      <div ref={sheetRef} style={sheetStyle} className={`calendar-entry__sheet motion-origin ${closing ? 'motion-origin-out' : 'motion-origin-in'}`} role="dialog" aria-modal="true" aria-label="New calendar entry">
        <div className="calendar-entry__head">
          <div>
            <p className="calendar-entry__kicker">Add to {parseDateKey(dayKey).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</p>
            <h2>New commitment</h2>
          </div>
          <button type="button" className="calendar-entry__close" onClick={close} aria-label="Close new entry">Close</button>
        </div>
        <div className="calendar-entry__tabs" role="tablist" aria-label="Entry type">
          <button type="button" role="tab" aria-selected={mode === 'meeting'} onClick={() => setMode('meeting')}>
            Meeting or event
          </button>
          <button type="button" role="tab" aria-selected={mode === 'task'} onClick={() => setMode('task')}>
            Task
          </button>
        </div>
        {mode === 'task' ? (
          <div className="calendar-entry__task">
            <p>Tasks use the normal capture sheet. The day you are looking at is already set.</p>
            <button type="button" className="calendar-entry__primary" onClick={() => onChooseTask(dateValue)}>
              Open task capture
            </button>
          </div>
        ) : (
          <form className="calendar-entry__form" onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}>
            <label>
              <span>Name</span>
              <input value={title} onChange={(event) => setTitle(event.target.value)} autoFocus placeholder="e.g. Site visit at Ashworth" />
            </label>
            <div className="calendar-entry__row">
              <label>
                <span>Kind</span>
                <select value={kind} onChange={(event) => setKind(event.target.value)}>
                  {KIND_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </label>
              <label>
                <span>Day</span>
                <input type="date" value={dateValue} onChange={(event) => setDateValue(event.target.value)} />
              </label>
            </div>
            <div className="calendar-entry__row">
              <label>
                <span>Start</span>
                <input type="time" value={startValue} onChange={(event) => setStartValue(event.target.value)} />
              </label>
              <label>
                <span>Minutes</span>
                <input type="number" min={5} max={1440} step={5} value={duration} onChange={(event) => setDuration(event.target.value)} />
              </label>
            </div>
            <label>
              <span>Place</span>
              <input value={place} onChange={(event) => setPlace(event.target.value)} placeholder="Optional" />
            </label>
            <label>
              <span>People</span>
              <input value={people} onChange={(event) => setPeople(event.target.value)} placeholder="Names, comma separated" />
            </label>
            {jobs.length ? (
              <label>
                <span>Job</span>
                <select value={jobId} onChange={(event) => setJobId(event.target.value)}>
                  <option value="">No job</option>
                  {jobs.map((job) => (
                    <option key={job.id} value={job.id}>{job.name}</option>
                  ))}
                </select>
              </label>
            ) : null}
            <label>
              <span>Notes</span>
              <textarea rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Optional" />
            </label>
            {error ? (
              <div className={`calendar-entry__error ${errorShake}`} role="alert">
                <p>{error}</p>
                {conflicts.length ? (
                  <button type="button" className="calendar-entry__secondary" onClick={pickNextFree}>
                    Use next free time
                  </button>
                ) : null}
              </div>
            ) : null}
            <div className="calendar-entry__actions">
              <MagneticButton type="submit" className="calendar-entry__primary" disabled={saving}>
                <StateSwap swapKey={saving}>{saving ? 'Saving…' : 'Save meeting'}</StateSwap>
              </MagneticButton>
              <button type="button" className="calendar-entry__secondary" onClick={close} disabled={saving}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
