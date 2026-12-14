'use client';

/**
 * The clash read.
 *
 * One named double-booking is worth more than a number. When a layer did not
 * load the strip says so, because "no clash" would be a guess.
 */

import type { CalendarView } from '@/lib/calendar/grid';
import {
  layerLabels,
  partialNote,
  type CalendarClash,
  type CalendarFit,
  type CalendarLayer,
} from '@/lib/calendar/layers';

function count(total: number, one: string, many: string): string {
  return `${total} ${total === 1 ? one : many}`;
}

export default function ClashStrip({
  fit,
  view,
  visible,
  onOpen,
  onRetry,
}: {
  fit: CalendarFit;
  view: CalendarView;
  visible: Set<CalendarLayer>;
  onOpen: (clash: CalendarClash) => void;
  onRetry: () => void;
}) {
  const partial = partialNote(fit);
  const first = fit.clashes[0];

  if (!first) {
    if (!partial) return null;
    return (
      <section className="calendar-clash" data-partial="true" aria-label="Fit read is partial">
        <span className="calendar-clash__flag" aria-hidden="true">
          !
        </span>
        <div className="calendar-clash__body">
          <p className="calendar-clash__title">Fit read is partial</p>
          <p className="calendar-clash__text">
            {partial}. This read cannot count{' '}
            {fit.unavailable.length === 1 ? 'that layer' : 'those layers'} or find a clash in{' '}
            {fit.unavailable.length === 1 ? 'it' : 'them'}.
          </p>
          <p className="calendar-clash__sub">
            {count(fit.commitmentCount, 'commitment', 'commitments')} in the layers that loaded.
          </p>
        </div>
        <button type="button" className="calendar-clash__action" onClick={onRetry}>
          Retry
        </button>
      </section>
    );
  }

  const date = first.startAt.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
  const hidden = [...new Set(first.items.map((item) => item.layer))].filter(
    (layer) => !visible.has(layer)
  );
  const more = fit.clashes.length - 1;

  return (
    <section className="calendar-clash" aria-label="Clash in this period">
      <span className="calendar-clash__flag" aria-hidden="true">
        !
      </span>
      <div className="calendar-clash__body">
        <p className="calendar-clash__title">
          {fit.clashes.length === 1 ? 'One clash' : `${fit.clashes.length} clashes`} · {date} ·{' '}
          {count(first.minutes, 'minute', 'minutes')}
        </p>
        <p className="calendar-clash__text">{first.summary}</p>
        {hidden.length ? (
          <p className="calendar-clash__sub">
            {layerLabels(hidden)} hidden. The clash still counts.
          </p>
        ) : null}
        {more > 0 ? (
          <p className="calendar-clash__sub">
            {count(more, 'more clash', 'more clashes')} in this {view}.
          </p>
        ) : null}
        {partial ? (
          <p className="calendar-clash__sub">{partial}. This read may miss a clash.</p>
        ) : null}
      </div>
      <button
        type="button"
        className="calendar-clash__action"
        onClick={() => (partial ? onRetry() : onOpen(first))}
      >
        {partial
          ? 'Retry'
          : view === 'day'
            ? 'View'
            : `Open ${first.startAt.toLocaleDateString('en-GB', { weekday: 'short' })}`}
      </button>
    </section>
  );
}
