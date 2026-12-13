'use client';

/**
 * One commitment, opened from any calendar view.
 *
 * Provider events are read-only, so the panel states where the block came from
 * and offers no edit. A Dokkit meeting links to its record, which is where the
 * work on it happens.
 */

import Link from 'next/link';
import { fmtMins } from '@/lib/timeFormat';
import type { CalendarLensItem } from '@/lib/calendar/lens';
import { clockLabel } from '@/lib/calendar/grid';

function when(item: CalendarLensItem): string {
  if (item.allDay) {
    return item.startAt.toLocaleDateString('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }
  const day = item.startAt.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  return `${day} · ${clockLabel(item.startAt)}–${clockLabel(item.endAt)}`;
}

export default function CalendarDetail({
  item,
  onClose,
}: {
  item: CalendarLensItem;
  onClose: () => void;
}) {
  return (
    <aside className="calendar-detail" role="dialog" aria-label="Commitment details" aria-modal="false">
      <div className="calendar-detail__panel">
        <div className="calendar-detail__head">
          <p className="calendar-detail__kicker">
            {item.readOnly ? 'Outlook · read-only' : 'Dokkit meeting'}
            {item.status === 'tentative' ? ' · tentative' : ''}
          </p>
          <button
            type="button"
            className="calendar-detail__close"
            aria-label="Close details"
            onClick={onClose}
            autoFocus
          >
            Close
          </button>
        </div>
        <h2 className="calendar-detail__title">{item.title}</h2>
        <p className="calendar-detail__when">{when(item)}</p>
        <p className="calendar-detail__glance">
          {fmtMins(item.durationMins)} long
          {item.minutes === 0
            ? ' · outside the workday, not counted'
            : ` · ${fmtMins(item.minutes)} counted`}
        </p>
        {item.location ? <p className="calendar-detail__place">{item.location}</p> : null}
        {item.description ? <p className="calendar-detail__notes">{item.description}</p> : null}
        <div className="calendar-detail__actions">
          {item.href ? (
            <Link className="calendar-detail__action" href={item.href}>
              Open meeting
            </Link>
          ) : (
            <span className="calendar-detail__note">
              This block comes from Outlook. Changes happen in the connected calendar.
            </span>
          )}
        </div>
      </div>
    </aside>
  );
}
