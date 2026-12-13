'use client';

/**
 * The three calendar drawings.
 *
 * Each one is given the same day lens rows, so a block keeps its origin,
 * status and counted minutes wherever it appears. Layout maths (columns,
 * hours, clipping) comes from `lib/calendar/grid`; these components only draw.
 */

import type { CSSProperties } from 'react';
import type { CalendarLensItem } from '@/lib/calendar/lens';
import {
  blockGeometry,
  clockLabel,
  clipToDay,
  hourLabel,
  layoutOverlaps,
  offsetFromWindow,
  timelineWindow,
  type CalendarDay,
  type OverlapInput,
  type OverlapPlacement,
  type TimelineWindow,
} from '@/lib/calendar/grid';

export type CalendarRow = {
  day: CalendarDay;
  items: CalendarLensItem[];
  /** Counted minutes on this day, from the shared day lens. */
  blockedMins: number;
};

type Block = OverlapInput & { item: CalendarLensItem; allDay?: boolean };

function splitItems(day: CalendarDay, items: CalendarLensItem[]) {
  const allDay: CalendarLensItem[] = [];
  const blocks: Block[] = [];
  for (const item of items) {
    if (item.allDay) {
      allDay.push(item);
      continue;
    }
    const clipped = clipToDay(item.startAt, item.endAt, day.date);
    if (!clipped) continue;
    blocks.push({ item, ...clipped });
  }
  return { allDay, blocks };
}

function eventTime(item: CalendarLensItem): string {
  if (item.allDay) return 'All day';
  return `${clockLabel(item.startAt)}–${clockLabel(item.endAt)}`;
}

function eventLabel(item: CalendarLensItem): string {
  const parts = [
    item.title,
    eventTime(item),
    item.readOnly ? 'Outlook, read-only' : 'Dokkit meeting',
    item.status === 'tentative' ? 'tentative' : null,
    item.minutes === 0 ? 'not counted in the workday' : null,
    item.location,
  ].filter(Boolean);
  return parts.join(', ');
}

function hoursBetween(startMins: number, endMins: number): number[] {
  const hours: number[] = [];
  for (let minute = Math.ceil(startMins / 60) * 60; minute <= endMins; minute += 60) {
    if (minute === 1440) break;
    hours.push(minute / 60);
  }
  return hours;
}

function hoursStyle(window: TimelineWindow): CSSProperties {
  return { '--calendar-hours': String(window.hours) } as CSSProperties;
}

function HourGutter({ window }: { window: TimelineWindow }) {
  return (
    <div className="calendar-gutter" aria-hidden="true">
      {hoursBetween(window.startMins, window.endMins).map((hour) => (
        <span key={hour} className="calendar-gutter__label" style={{ top: offsetFromWindow(hour * 60, window) }}>
          {hourLabel(hour)}
        </span>
      ))}
    </div>
  );
}

function NowLine({ window, now }: { window: TimelineWindow; now: Date }) {
  const minutes = now.getHours() * 60 + now.getMinutes();
  if (minutes < window.startMins || minutes > window.endMins) return null;
  return (
    <div className="calendar-now" style={{ top: offsetFromWindow(minutes, window) }} aria-hidden="true">
      <span className="calendar-now__dot" />
    </div>
  );
}

function EventBlock({
  placement,
  window,
  selected,
  onSelect,
}: {
  placement: OverlapPlacement<Block>;
  window: TimelineWindow;
  selected: boolean;
  onSelect: (item: CalendarLensItem) => void;
}) {
  const item = placement.item.item;
  const short = placement.endMins - placement.startMins < 30;
  return (
    <button
      type="button"
      className="calendar-event"
      style={blockGeometry(placement, window) as CSSProperties}
      data-origin={item.origin}
      data-state={item.status}
      data-counted={item.minutes > 0 ? 'true' : 'false'}
      data-selected={selected ? 'true' : undefined}
      data-short={short ? 'true' : undefined}
      aria-pressed={selected}
      aria-label={eventLabel(item)}
      onClick={() => onSelect(item)}
    >
      <span className="calendar-event__title">{item.title}</span>
      <span className="calendar-event__meta">
        {clockLabel(item.startAt)}
        {item.location ? ` · ${item.location}` : ''}
      </span>
    </button>
  );
}

function AllDayBand({
  items,
  selectedKey,
  onSelect,
  label = 'All day',
}: {
  items: CalendarLensItem[];
  selectedKey: string | null;
  onSelect: (item: CalendarLensItem) => void;
  label?: string;
}) {
  return (
    <div className="calendar-allday">
      <span className="calendar-allday__label">{label}</span>
      <div className="calendar-allday__items">
        {items.length === 0 ? <span className="calendar-allday__empty">—</span> : null}
        {items.map((item) => (
          <button
            key={item.key}
            type="button"
            className="calendar-allday__item"
            data-origin={item.origin}
            data-selected={selectedKey === item.key ? 'true' : undefined}
            aria-pressed={selectedKey === item.key}
            aria-label={eventLabel(item)}
            onClick={() => onSelect(item)}
          >
            {item.title}
          </button>
        ))}
      </div>
    </div>
  );
}

export function DayTimeline({
  row,
  workStartMins,
  workEndMins,
  selectedKey,
  onSelect,
  now,
}: {
  row: CalendarRow;
  workStartMins: number;
  workEndMins: number;
  selectedKey: string | null;
  onSelect: (item: CalendarLensItem) => void;
  now: Date;
}) {
  const { allDay, blocks } = splitItems(row.day, row.items);
  const window = timelineWindow(blocks, workStartMins, workEndMins);
  const placed = layoutOverlaps(blocks);

  return (
    <section className="calendar-timeline" aria-label={`Timeline for ${row.day.key}`}>
      {allDay.length ? (
        <AllDayBand items={allDay} selectedKey={selectedKey} onSelect={onSelect} />
      ) : null}
      <div className="calendar-timeline__frame" style={hoursStyle(window)}>
        <HourGutter window={window} />
        <div className="calendar-timeline__canvas">
          {placed.map((placement) => (
            <EventBlock
              key={placement.item.item.key}
              placement={placement}
              window={window}
              selected={selectedKey === placement.item.item.key}
              onSelect={onSelect}
            />
          ))}
          {row.day.isToday ? <NowLine window={window} now={now} /> : null}
        </div>
      </div>
    </section>
  );
}

export function WeekGrid({
  rows,
  workStartMins,
  workEndMins,
  selectedKey,
  onSelect,
  onOpenDay,
  now,
}: {
  rows: CalendarRow[];
  workStartMins: number;
  workEndMins: number;
  selectedKey: string | null;
  onSelect: (item: CalendarLensItem) => void;
  onOpenDay: (day: CalendarDay) => void;
  now: Date;
}) {
  const split = rows.map((row) => ({ row, ...splitItems(row.day, row.items) }));
  const window = timelineWindow(
    split.flatMap((entry) => entry.blocks),
    workStartMins,
    workEndMins
  );
  const hours = hoursBetween(window.startMins, window.endMins);

  return (
    <section className="calendar-week" aria-label="Week timetable">
      <div className="calendar-week__scroll">
        <div className="calendar-week__inner">
          <div className="calendar-week__head">
            <span className="calendar-week__corner" aria-hidden="true" />
            {split.map(({ row }) => (
              <button
                key={row.day.key}
                type="button"
                className="calendar-week__day"
                data-today={row.day.isToday ? 'true' : undefined}
                aria-label={`Open ${row.day.date.toLocaleDateString('en-GB', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                })}`}
                onClick={() => onOpenDay(row.day)}
              >
                <span className="calendar-week__weekday">
                  {row.day.date.toLocaleDateString('en-GB', { weekday: 'short' })}
                </span>
                <span className="calendar-week__date">{row.day.date.getDate()}</span>
              </button>
            ))}
          </div>

          <div className="calendar-week__allday">
            <span className="calendar-week__corner calendar-week__corner--label">All day</span>
            {split.map(({ row, allDay }) => (
              <div key={row.day.key} className="calendar-week__allday-cell">
                {allDay.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className="calendar-week__allday-item"
                    data-origin={item.origin}
                    data-selected={selectedKey === item.key ? 'true' : undefined}
                    aria-pressed={selectedKey === item.key}
                    aria-label={eventLabel(item)}
                    onClick={() => onSelect(item)}
                  >
                    {item.title}
                  </button>
                ))}
              </div>
            ))}
          </div>

          <div className="calendar-week__body" style={hoursStyle(window)}>
            <div className="calendar-gutter calendar-week__gutter" aria-hidden="true">
              {hours.map((hour) => (
                <span
                  key={hour}
                  className="calendar-gutter__label"
                  style={{ top: offsetFromWindow(hour * 60, window) }}
                >
                  {hourLabel(hour)}
                </span>
              ))}
            </div>
            {split.map(({ row, blocks }) => (
              <div
                key={row.day.key}
                className="calendar-week__column"
                data-today={row.day.isToday ? 'true' : undefined}
                data-weekend={row.day.date.getDay() === 0 || row.day.date.getDay() === 6 ? 'true' : undefined}
              >
                {layoutOverlaps(blocks).map((placement) => (
                  <EventBlock
                    key={placement.item.item.key}
                    placement={placement}
                    window={window}
                    selected={selectedKey === placement.item.item.key}
                    onSelect={onSelect}
                  />
                ))}
                {row.day.isToday ? <NowLine window={window} now={now} /> : null}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

const MONTH_CHIP_LIMIT = 3;

export function MonthGrid({
  rows,
  selectedKey,
  onSelect,
  onOpenDay,
}: {
  rows: CalendarRow[];
  selectedKey: string | null;
  onSelect: (item: CalendarLensItem) => void;
  onOpenDay: (day: CalendarDay) => void;
}) {
  const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  return (
    <section className="calendar-month" aria-label="Month grid">
      <div className="calendar-month__weekdays" aria-hidden="true">
        {weekdays.map((weekday) => (
          <span key={weekday}>{weekday}</span>
        ))}
      </div>
      <div className="calendar-month__grid">
        {rows.map(({ day, items }) => {
          const visible = items.slice(0, MONTH_CHIP_LIMIT);
          const hidden = items.length - visible.length;
          return (
            <div
              key={day.key}
              className="calendar-month__cell"
              data-outside={!day.inMonth ? 'true' : undefined}
              data-today={day.isToday ? 'true' : undefined}
              data-weekend={
                day.date.getDay() === 0 || day.date.getDay() === 6 ? 'true' : undefined
              }
            >
              <button
                type="button"
                className="calendar-month__date"
                aria-label={`Open ${day.date.toLocaleDateString('en-GB', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long',
                })}`}
                onClick={() => onOpenDay(day)}
              >
                {day.date.getDate()}
              </button>
              <div className="calendar-month__chips">
                {visible.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className="calendar-month__chip"
                    data-origin={item.origin}
                    data-state={item.status}
                    data-selected={selectedKey === item.key ? 'true' : undefined}
                    aria-pressed={selectedKey === item.key}
                    aria-label={eventLabel(item)}
                    onClick={() => onSelect(item)}
                  >
                    <span className="calendar-month__chip-time">
                      {item.allDay ? '' : clockLabel(item.startAt)}
                    </span>
                    <span className="calendar-month__chip-title">{item.title}</span>
                  </button>
                ))}
                {hidden > 0 ? (
                  <button
                    type="button"
                    className="calendar-month__more"
                    aria-label={`Show all ${items.length} commitments on ${day.date.toLocaleDateString(
                      'en-GB',
                      { weekday: 'long', day: 'numeric', month: 'long' }
                    )}`}
                    onClick={() => onOpenDay(day)}
                  >
                    +{hidden} more
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
