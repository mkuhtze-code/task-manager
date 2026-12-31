'use client';

/**
 * One commitment, opened from any calendar view.
 *
 * Google and Outlook events stay read-only, with their stored provider link.
 * A Dokkit meeting edits and deletes in place through the shared meeting route,
 * so Today, Meetings and the calendar always show one record.
 */

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { HoldToConfirm, MagneticButton, StateSwap, celebrateSuccess, useErrorShake, useMotionDismiss, useMotionOrigin } from '@/lib/ui/motion';
import { fmtMins } from '@/lib/timeFormat';
import type { CalendarLensItem, CalendarLensMeeting } from '@/lib/calendar/lens';
import { TeamItemAction, teamActionLabel } from '@/components/teams/TeamActionSheet';
import { clockLabel, dateKey } from '@/lib/calendar/grid';
import EventTripActions from '@/components/EventTripActions';
import { formatEventTravelLabel, type EventTravelSummary } from '@/lib/mobility/eventTravel';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

function sameLocalDay(a: Date, b: Date): boolean {
  return dateKey(a) === dateKey(b);
}

function fullDate(date: Date): string {
  return date.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function shortDay(date: Date): string {
  return date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

function lastAllDayDate(endAt: Date): Date {
  // All-day end dates are exclusive midnight. Show the last day the event covers.
  const last = new Date(endAt.getTime() - 1);
  return last.getTime() >= endAt.getTime() - ONE_DAY_MS ? last : endAt;
}

function when(item: CalendarLensItem): string {
  if (item.kind === 'band') return `${fullDate(item.startAt)} · date range`;
  if (item.kind === 'marker') {
    return item.allDay
      ? `${fullDate(item.startAt)} · no time set`
      : `${fullDate(item.startAt)} · ${clockLabel(item.startAt)}`;
  }
  if (item.allDay) {
    const last = lastAllDayDate(item.endAt);
    if (sameLocalDay(item.startAt, last)) return `${fullDate(item.startAt)} · All day`;
    return `All day · ${shortDay(item.startAt)} – ${shortDay(last)}`;
  }
  if (!sameLocalDay(item.startAt, item.endAt)) {
    return `${shortDay(item.startAt)} ${clockLabel(item.startAt)} – ${shortDay(item.endAt)} ${clockLabel(item.endAt)}`;
  }
  return `${shortDay(item.startAt)} · ${clockLabel(item.startAt)}–${clockLabel(item.endAt)}`;
}

function meetingKindLabel(kind: string): string {
  const labels: Record<string, string> = {
    appointment: 'Appointment',
    meeting: 'Meeting',
    call: 'Call',
    inspection: 'Site visit',
    event: 'Event',
    booking: 'Booking',
    other: 'Commitment',
  };
  return labels[kind] || 'Commitment';
}

function kicker(item: CalendarLensItem): string {
  if (item.layer === 'external') return 'Connected calendar · read-only';
  if (item.layer === 'tasks') return 'Task · date';
  if (item.layer === 'jobs') return 'Job · date range';
  const kind = item.meetingKind && item.meetingKind !== 'meeting' ? ` · ${meetingKindLabel(item.meetingKind)}` : '';
  return `Dokkit meeting${kind}`;
}

function glance(item: CalendarLensItem): string {
  if (item.kind === 'marker') {
    const effort = item.estimateMins ? `Estimated ${fmtMins(item.estimateMins)} · ` : '';
    return `${effort}counts as a commitment, not hours`;
  }
  if (item.kind === 'band') return 'Date range · does not block hours';
  const length = fmtMins(item.durationMins);
  if (item.minutes === 0) return `${length} on this day · outside the workday, not counted`;
  return `${length} on this day · ${fmtMins(item.minutes)} counted`;
}

function actionLabel(item: CalendarLensItem): string {
  if (item.layer === 'tasks') return 'Open task';
  if (item.layer === 'jobs') return 'Open job';
  return 'Open meeting';
}

function safeUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = /https?:\/\/[^\s<>"')]+/i.exec(value);
  if (!match) return null;
  try {
    const url = new URL(match[0]);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.toString();
  } catch {
    return null;
  }
}

function providerLabel(url: string): string {
  if (/calendar\.google\.com|google\.com\/calendar/i.test(url)) return 'Open in Google Calendar';
  if (/outlook\.|office\.com|live\.com/i.test(url)) return 'Open in Outlook';
  return 'Open in calendar';
}

function localDateValue(date: Date): string {
  return dateKey(date);
}

function localTimeValue(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export default function CalendarDetail({
  item,
  userId,
  meeting = null,
  jobName = null,
  eventTravel = null,
  eventTravelTimeZone,
  sameDayStopCount = 0,
  onLinkTrip,
  onUpdateMeeting,
  onDeleteMeeting,
  onClose,
}: {
  item: CalendarLensItem;
  userId?: string;
  meeting?: CalendarLensMeeting | null;
  jobName?: string | null;
  eventTravel?: EventTravelSummary | null;
  eventTravelTimeZone?: string;
  sameDayStopCount?: number;
  onLinkTrip?: (tripId: string | null) => Promise<boolean>;
  onUpdateMeeting?: (meetingId: string, body: Record<string, unknown>) => Promise<{ ok: boolean; error?: string }>;
  onDeleteMeeting?: (meetingId: string) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}) {
  const editableMeeting =
    item.layer === 'meetings' &&
    item.kind === 'block' &&
    Boolean(meeting?.updated_at && onUpdateMeeting && onDeleteMeeting);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const { closing, close } = useMotionDismiss(onClose);
  const { ref: detailRef, style: detailStyle } = useMotionOrigin<HTMLElement>();
  const [error, setError] = useState<string | null>(null);
  const errorShake = useErrorShake(error);
  const [title, setTitle] = useState(item.title);
  const [dateValue, setDateValue] = useState(localDateValue(item.startAt));
  const [timeValue, setTimeValue] = useState(localTimeValue(item.startAt));
  const [duration, setDuration] = useState(String(Math.max(5, Math.round(item.durationMins || 60))));
  const [place, setPlace] = useState(item.location ?? '');
  const [notes, setNotes] = useState(item.description ?? '');

  useEffect(() => {
    setEditing(false);
    setConfirmDelete(false);
    setSavedNotice(false);
    setError(null);
    setTitle(item.title);
    setDateValue(localDateValue(item.startAt));
    setTimeValue(localTimeValue(item.startAt));
    setDuration(String(Math.max(5, Math.round(item.durationMins || 60))));
    setPlace(item.location ?? '');
    setNotes(item.description ?? '');
  }, [item.key, item.title, item.startAt, item.durationMins, item.location, item.description]);

  const travelLine = item.kind === 'block' && eventTravel ? formatEventTravelLabel(eventTravel, eventTravelTimeZone) : null;
  const joinUrl = safeUrl(item.description);
  const externalUrl = item.externalUrl && safeUrl(item.externalUrl) !== null ? item.externalUrl : null;
  const people = item.people ?? [];

  async function saveEdit() {
    if (!meeting || !onUpdateMeeting) return;
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('Give the meeting a name.');
      return;
    }
    const mins = Number(duration);
    if (!Number.isFinite(mins) || mins < 5 || mins > 1440) {
      setError('Duration must be between 5 and 1440 minutes.');
      return;
    }
    if (!dateValue || !timeValue) {
      setError('Choose a day and a start time.');
      return;
    }
    const [year, month, day] = dateValue.split('-').map(Number);
    const [hour, minute] = timeValue.split(':').map(Number);
    const start = new Date(year, month - 1, day, hour, minute, 0, 0);
    if (Number.isNaN(start.getTime())) {
      setError('Choose a valid day and time.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await onUpdateMeeting(meeting.id, {
        expectedUpdatedAt: meeting.updated_at,
        text: cleanTitle,
        startTime: start.toISOString(),
        durationMins: Math.round(mins),
        locationText: place.trim() || null,
        notes: notes.trim() || null,
      });
      if (!result.ok) {
        setError(result.error ?? 'Could not save this meeting. Try again.');
        return;
      }
      setEditing(false);
      celebrateSuccess();
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2500);
    } finally {
      setSaving(false);
    }
  }

  async function deleteMeeting() {
    if (!meeting || !onDeleteMeeting) return;
    setSaving(true);
    setError(null);
    try {
      const result = await onDeleteMeeting(meeting.id);
      if (!result.ok) {
        setError(result.error ?? 'Could not delete this meeting. Try again.');
        setConfirmDelete(false);
        return;
      }
      await close();
    } finally {
      setSaving(false);
    }
  }

  return (
    <aside ref={detailRef} style={detailStyle} className={`calendar-detail motion-origin ${closing ? 'motion-origin-out' : 'motion-origin-in'}`} role="dialog" aria-label="Commitment details" aria-modal="false">
      <div className="calendar-detail__panel">
        <div className="calendar-detail__head">
          <p className="calendar-detail__kicker">
            {kicker(item)}
            {item.status === 'tentative' ? ' · tentative' : ''}
          </p>
          <button
            type="button"
            className="calendar-detail__close"
            aria-label="Close details"
            onClick={close}
            autoFocus
          >
            Close
          </button>
        </div>

        {editing && meeting ? (
          <form
            className="calendar-detail__form"
            onSubmit={(event) => {
              event.preventDefault();
              void saveEdit();
            }}
          >
            <label>
              <span>Name</span>
              <input value={title} onChange={(event) => setTitle(event.target.value)} autoFocus />
            </label>
            <div className="calendar-detail__form-row">
              <label>
                <span>Day</span>
                <input type="date" value={dateValue} onChange={(event) => setDateValue(event.target.value)} />
              </label>
              <label>
                <span>Start</span>
                <input type="time" value={timeValue} onChange={(event) => setTimeValue(event.target.value)} />
              </label>
              <label>
                <span>Minutes</span>
                <input
                  type="number"
                  min={5}
                  max={1440}
                  step={5}
                  value={duration}
                  onChange={(event) => setDuration(event.target.value)}
                />
              </label>
            </div>
            <label>
              <span>Place</span>
              <input value={place} onChange={(event) => setPlace(event.target.value)} />
            </label>
            <label>
              <span>Notes</span>
              <textarea rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} />
            </label>
            {error ? <p className={`calendar-detail__error ${errorShake}`} role="alert">{error}</p> : null}
            <div className="calendar-detail__actions">
              <MagneticButton type="submit" className="calendar-detail__action" disabled={saving}>
                <StateSwap swapKey={saving}>{saving ? 'Saving…' : 'Save'}</StateSwap>
              </MagneticButton>
              <button
                type="button"
                className="calendar-detail__action calendar-detail__action--quiet"
                onClick={() => {
                  setEditing(false);
                  setError(null);
                }}
                disabled={saving}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <>
            <h2 className="calendar-detail__title">{item.title}</h2>
            {savedNotice ? <p className="settings-saved" role="status"><StateSwap swapKey={savedNotice}>Saved</StateSwap></p> : null}
            <p className="calendar-detail__when">{when(item)}</p>
            <p className="calendar-detail__glance">{glance(item)}</p>
            {item.location ? <p className="calendar-detail__place">{item.location}</p> : null}
            {people.length ? (
              <p className="calendar-detail__people">
                <strong>With:</strong> {people.join(', ')}
              </p>
            ) : null}
            {jobName || item.jobId ? (
              <p className="calendar-detail__job">
                <strong>Job:</strong>{' '}
                {item.jobId ? (
                  <Link href={`/jobs/${item.jobId}`}>{jobName || 'Open linked job'}</Link>
                ) : (
                  jobName
                )}
              </p>
            ) : null}
            {travelLine ? <p className="calendar-detail__travel">{travelLine}</p> : null}
            {item.description ? <p className="calendar-detail__notes">{item.description}</p> : null}
            {joinUrl && joinUrl !== externalUrl ? (
              <p className="calendar-detail__join">
                <a href={joinUrl} target="_blank" rel="noreferrer">Join link</a>
              </p>
            ) : null}
            {item.kind === 'block' && userId && onLinkTrip && (item.layer === 'meetings' || item.layer === 'external') ? (
              <EventTripActions
                userId={userId}
                title={item.title}
                startAt={item.startAt.toISOString()}
                endAt={item.endAt.toISOString()}
                tripId={item.tripId ?? null}
                sameDayStopCount={sameDayStopCount}
                timeZone={eventTravelTimeZone}
                onLinkTrip={onLinkTrip}
              />
            ) : null}
            {error ? <p className={`calendar-detail__error ${errorShake}`} role="alert">{error}</p> : null}
            {confirmDelete && meeting ? (
              <div className="calendar-detail__confirm" role="alertdialog" aria-label="Confirm delete meeting">
                <p>Delete “{meeting.text}”? This removes it from Today, Meetings and the calendar.</p>
                <div className="calendar-detail__actions">
                  <HoldToConfirm
                    className="calendar-detail__action calendar-detail__action--danger"
                    hint="Hold"
                    onClickFallback={() => void deleteMeeting()}
                    onConfirm={() => void deleteMeeting()}
                    disabled={saving}
                  >
                    {saving ? 'Deleting…' : 'Delete meeting'}
                  </HoldToConfirm>
                  <button
                    type="button"
                    className="calendar-detail__action calendar-detail__action--quiet"
                    onClick={() => setConfirmDelete(false)}
                    disabled={saving}
                  >
                    Keep it
                  </button>
                </div>
              </div>
            ) : (
              <div className="calendar-detail__actions">
                {item.href ? (
                  <Link className="calendar-detail__action" href={item.href}>
                    {actionLabel(item)}
                  </Link>
                ) : null}
                {externalUrl ? (
                  <a
                    className="calendar-detail__action"
                    href={externalUrl}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {providerLabel(externalUrl)}
                  </a>
                ) : null}
                {editableMeeting ? (
                  <button
                    type="button"
                    className="calendar-detail__action calendar-detail__action--quiet"
                    onClick={() => setEditing(true)}
                  >
                    Edit meeting
                  </button>
                ) : null}
                {editableMeeting ? (
                  <button
                    type="button"
                    className="calendar-detail__action calendar-detail__action--danger-quiet"
                    onClick={() => setConfirmDelete(true)}
                  >
                    Delete
                  </button>
                ) : null}
                {!item.readOnly && item.layer !== 'external' ? (
                  <TeamItemAction
                    item={{
                      kind:
                        item.layer === 'tasks'
                          ? 'task'
                          : item.layer === 'jobs'
                            ? 'job'
                            : 'meeting',
                      id: item.recordId,
                      title: item.title,
                      estimateMins: item.estimateMins,
                    }}
                    label={teamActionLabel(
                      item.layer === 'tasks'
                        ? 'task'
                        : item.layer === 'jobs'
                          ? 'job'
                          : 'meeting'
                    )}
                    className="calendar-detail__action"
                  />
                ) : null}
                {!item.href && !externalUrl ? (
                  <span className="calendar-detail__note">
                    This block comes from a connected calendar. Changes happen there.
                  </span>
                ) : null}
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
