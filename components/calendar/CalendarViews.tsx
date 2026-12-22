'use client';

/**
 * The three calendar drawings.
 *
 * Each one is given the same day lens rows, so a block keeps its origin,
 * status and counted minutes wherever it appears. Layout maths (columns,
 * hours, clipping) comes from `lib/calendar/grid`; these components only draw.
 *
 * A layer switch changes this file only. The rows still hold every commitment,
 * so the fit read above the drawing keeps its count.
 */

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { CalendarLensItem } from '@/lib/calendar/lens';
import type { CalendarLayer } from '@/lib/calendar/layers';
import {
  blockGeometry,
  clockLabel,
  clipToDay,
  hourLabel,
  layoutOverlaps,
  minutesOfDay,
  offsetFromWindow,
  snapMove,
  timelineWindow,
  type CalendarDay,
  type OverlapInput,
  type OverlapPlacement,
  type TimelineWindow,
} from '@/lib/calendar/grid';
import { LONG_PRESS_MS } from '@/lib/gestures/swipe';
import { fmtMins } from '@/lib/timeFormat';

export type CalendarRow = {
  day: CalendarDay;
  items: CalendarLensItem[];
  /** Counted minutes on this day, from the shared day lens. */
  blockedMins: number;
};

type Block = OverlapInput & { item: CalendarLensItem; allDay?: boolean };
type Marker = { item: CalendarLensItem; startMins: number };

function splitItems(day: CalendarDay, items: CalendarLensItem[], visible: Set<CalendarLayer>) {
  const allDay: CalendarLensItem[] = [];
  const bands: CalendarLensItem[] = [];
  const markers: Marker[] = [];
  const blocks: Block[] = [];
  for (const item of items) {
    if (!visible.has(item.layer)) continue;
    if (item.kind === 'band') {
      bands.push(item);
      continue;
    }
    if (item.kind === 'marker') {
      if (item.allDay) allDay.push(item);
      else markers.push({ item, startMins: minutesOfDay(item.startAt) });
      continue;
    }
    if (item.allDay) {
      allDay.push(item);
      continue;
    }
    const clipped = clipToDay(item.startAt, item.endAt, day.date);
    if (!clipped) continue;
    blocks.push({ item, ...clipped });
  }
  return { allDay, bands, markers, blocks };
}

function atDayMinutes(item: CalendarLensItem, minutes: number): Date {
  return new Date(
    item.startAt.getFullYear(),
    item.startAt.getMonth(),
    item.startAt.getDate(),
    0,
    minutes
  );
}

function eventTime(item: CalendarLensItem, startMins?: number): string {
  if (item.kind === 'band') return 'Date band';
  if (item.kind === 'marker') {
    return item.allDay ? 'No time set' : clockLabel(item.startAt);
  }
  if (item.allDay) return 'All day';
  if (startMins !== undefined) {
    return `${clockLabel(atDayMinutes(item, startMins))}–${clockLabel(
      atDayMinutes(item, startMins + item.durationMins)
    )}`;
  }
  return `${clockLabel(item.startAt)}–${clockLabel(item.endAt)}`;
}

function sourceLabel(item: CalendarLensItem): string {
  if (item.layer === 'external') return 'External calendar, read-only';
  if (item.layer === 'tasks') return 'Task marker';
  if (item.layer === 'jobs') return 'Job date band';
  return 'Dokkit meeting';
}

function eventLabel(item: CalendarLensItem, startMins?: number, clash = false): string {
  const parts = [
    item.title,
    eventTime(item, startMins),
    sourceLabel(item),
    item.status === 'tentative' ? 'tentative' : null,
    clash ? 'clash' : null,
    item.estimateMins ? `estimated ${item.estimateMins} minutes` : null,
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

function markerWindow(markers: Marker[]): OverlapInput[] {
  return markers.map((marker) => ({
    startMins: marker.startMins,
    endMins: Math.min(1440, marker.startMins + 1),
  }));
}

/**
 * A long hold opens the quick actions menu. A normal tap still selects the
 * item. The hold never blocks drag: EventBlock handles its own hold and drag.
 */
function useLongPressItem(
  item: CalendarLensItem,
  onSelect: (item: CalendarLensItem) => void,
  onLongPress?: (item: CalendarLensItem) => void
) {
  const timerRef = useRef<number | null>(null);
  const pointRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const suppressRef = useRef(false);
  const clear = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };
  useEffect(() => clear, []);
  return {
    onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => {
      if (event.button !== 0 || !onLongPress) return;
      clear();
      pointRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        pointRef.current = null;
        suppressRef.current = true;
        onLongPress(item);
        window.setTimeout(() => {
          suppressRef.current = false;
        }, 600);
      }, LONG_PRESS_MS);
    },
    onPointerMove: (event: ReactPointerEvent<HTMLButtonElement>) => {
      const point = pointRef.current;
      if (!point || point.pointerId !== event.pointerId) return;
      if (Math.hypot(event.clientX - point.x, event.clientY - point.y) > 10) {
        clear();
        pointRef.current = null;
      }
    },
    onPointerUp: () => {
      clear();
      pointRef.current = null;
    },
    onPointerCancel: () => {
      clear();
      pointRef.current = null;
    },
    onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
      if (suppressRef.current) {
        event.preventDefault();
        event.stopPropagation();
        suppressRef.current = false;
        return;
      }
      onSelect(item);
    },
  };
}

function TaskMarker({
  marker,
  window,
  selected,
  clash,
  variant,
  onSelect,
  onLongPress,
}: {
  marker: Marker;
  window: TimelineWindow;
  selected: boolean;
  clash: boolean;
  variant: 'day' | 'week';
  onSelect: (item: CalendarLensItem) => void;
  onLongPress?: (item: CalendarLensItem) => void;
}) {
  const { item, startMins } = marker;
  const press = useLongPressItem(item, onSelect, onLongPress);
  return (
    <button
      type="button"
      className={`calendar-marker calendar-marker--${variant}`}
      style={{ top: offsetFromWindow(startMins, window) }}
      data-clash={clash ? 'true' : undefined}
      data-selected={selected ? 'true' : undefined}
      aria-pressed={selected}
      aria-label={eventLabel(item, undefined, clash)}
      title={`${item.title} · ${eventTime(item)}${item.estimateMins ? ` · est. ${item.estimateMins}m` : ''}`}
      {...press}
    >
      <span className="calendar-marker__dot" aria-hidden="true" />
      {variant === 'day' ? (
        <>
          <span className="calendar-marker__title">{item.title}</span>
          <span className="calendar-marker__time">{eventTime(item)}</span>
        </>
      ) : null}
    </button>
  );
}

function BandButton({
  item,
  selected,
  onSelect,
  onLongPress,
}: {
  item: CalendarLensItem;
  selected: boolean;
  onSelect: (item: CalendarLensItem) => void;
  onLongPress?: (item: CalendarLensItem) => void;
}) {
  const press = useLongPressItem(item, onSelect, onLongPress);
  return (
    <button
      type="button"
      className="calendar-band__item"
      data-layer={item.layer}
      data-selected={selected ? 'true' : undefined}
      aria-pressed={selected}
      aria-label={eventLabel(item)}
      {...press}
    >
      <span className="calendar-band__title">{item.title}</span>
      <span className="calendar-band__meta">Date band</span>
    </button>
  );
}

function DayBands({
  items,
  selectedKey,
  onSelect,
  onLongPress,
}: {
  items: CalendarLensItem[];
  selectedKey: string | null;
  onSelect: (item: CalendarLensItem) => void;
  onLongPress?: (item: CalendarLensItem) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="calendar-band">
      <span className="calendar-band__label">Job</span>
      <div className="calendar-band__items">
        {items.map((item) => (
          <BandButton
            key={item.key}
            item={item}
            selected={selectedKey === item.key}
            onSelect={onSelect}
            onLongPress={onLongPress}
          />
        ))}
      </div>
    </div>
  );
}

function EventBlock({
  placement,
  window,
  selected,
  clash,
  onSelect,
  onMove,
  onLongPress,
}: {
  placement: OverlapPlacement<Block>;
  window: TimelineWindow;
  selected: boolean;
  clash: boolean;
  onSelect: (item: CalendarLensItem) => void;
  onMove?: (item: CalendarLensItem, startMins: number) => void;
  onLongPress?: (item: CalendarLensItem) => void;
}) {
  const item = placement.item.item;
  const durationMins = placement.endMins - placement.startMins;
  const short = durationMins < 30;
  // Provider events and every other layer stay read-only. A Dokkit meeting
  // moves after a long hold and drag, or with Alt and the up or down arrow.
  const editable = item.layer === 'meetings' && item.kind === 'block' && Boolean(onMove);
  const external = item.layer === 'external';
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startMins: number;
    minutesPerPx: number;
    moved: boolean;
    movedBeforeHold: boolean;
    held: boolean;
  } | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const suppressClickRef = useRef(false);
  const previewRef = useRef<number | null>(null);
  const [previewMins, setPreviewMins] = useState<number | null>(null);

  function clearHoldTimer() {
    if (holdTimerRef.current !== null) {
      globalThis.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }
  useEffect(() => clearHoldTimer, []);

  function setPreview(minutes: number | null) {
    previewRef.current = minutes;
    setPreviewMins(minutes);
  }

  function onPointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    if (!editable || event.button !== 0) return;
    const host = event.currentTarget.parentElement;
    if (!host || host.clientHeight <= 0) return;
    const span = Math.max(1, window.endMins - window.startMins);
    const button = event.currentTarget;
    const pointerId = event.pointerId;
    clearHoldTimer();
    dragRef.current = {
      pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startMins: placement.startMins,
      minutesPerPx: span / host.clientHeight,
      moved: false,
      movedBeforeHold: false,
      held: false,
    };
    try {
      button.setPointerCapture(pointerId);
    } catch {
      /* capture is a bonus; the block still follows the pointer */
    }
    holdTimerRef.current = globalThis.setTimeout(() => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== pointerId) return;
      drag.held = true;
      holdTimerRef.current = null;
      setPreview(drag.startMins);
    }, LONG_PRESS_MS) as unknown as number;
  }

  function onPointerMove(event: ReactPointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.held) {
      if (Math.hypot(dx, dy) > 10) {
        clearHoldTimer();
        drag.movedBeforeHold = true;
      }
      return;
    }
    if (Math.abs(dy) >= 3) drag.moved = true;
    const delta = Math.round(dy * drag.minutesPerPx);
    setPreview(snapMove(drag.startMins, delta, durationMins, window));
  }

  function finishDrag(event: ReactPointerEvent<HTMLButtonElement>, commit: boolean) {
    clearHoldTimer();
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const next = previewRef.current;
    setPreview(null);
    if (commit && drag.movedBeforeHold) {
      // A drag that started before the hold does not move or open the detail.
      suppressClickRef.current = true;
      setTimeout(() => {
        suppressClickRef.current = false;
      }, 300);
      return;
    }
    if (commit && drag.held && !drag.moved && onLongPress) {
      suppressClickRef.current = true;
      setTimeout(() => {
        suppressClickRef.current = false;
      }, 300);
      onLongPress(item);
      return;
    }
    if (!drag.held || !commit || !drag.moved || next === null || next === drag.startMins || !onMove) return;
    // A drag ends with a click on the block. Do not open the detail panel.
    suppressClickRef.current = true;
    setTimeout(() => {
      suppressClickRef.current = false;
    }, 300);
    onMove(item, next);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (!editable || !event.altKey) return;
    const delta = event.key === 'ArrowUp' ? -15 : event.key === 'ArrowDown' ? 15 : 0;
    if (!delta) return;
    event.preventDefault();
    const next = snapMove(placement.startMins, delta, durationMins, window);
    if (next !== placement.startMins) onMove?.(item, next);
  }

  const shown: OverlapPlacement<Block> =
    previewMins === null
      ? placement
      : { ...placement, startMins: previewMins, endMins: previewMins + durationMins };

  const meta = [
    previewMins === null ? clockLabel(item.startAt) : clockLabel(atDayMinutes(item, previewMins)),
    item.location,
    external ? 'read-only' : null,
    clash ? 'clash' : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <button
      type="button"
      className="calendar-event"
      style={blockGeometry(shown, window) as CSSProperties}
      data-origin={item.origin}
      data-layer={item.layer}
      data-state={item.status}
      data-counted={item.minutes > 0 ? 'true' : 'false'}
      data-clash={clash ? 'true' : undefined}
      data-selected={selected ? 'true' : undefined}
      data-short={short ? 'true' : undefined}
      data-draggable={editable ? 'true' : 'false'}
      data-dragging={previewMins !== null ? 'true' : undefined}
      draggable={false}
      aria-pressed={selected}
      aria-label={eventLabel(item, previewMins ?? undefined, clash)}
      aria-describedby={editable ? 'calendar-move-hint' : undefined}
      aria-keyshortcuts={editable ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
      title={editable ? 'Hold, then drag up or down to move. Hold Alt and press the up or down arrow.' : undefined}
      onTouchStart={(event) => event.stopPropagation()}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => finishDrag(event, true)}
      onPointerCancel={(event) => finishDrag(event, false)}
      onKeyDown={onKeyDown}
      onDragStart={(event) => event.preventDefault()}
      onClick={() => {
        if (suppressClickRef.current) return;
        onSelect(item);
      }}
    >
      <span className="calendar-event__title">{item.title}</span>
      <span className="calendar-event__meta">{meta}</span>
    </button>
  );
}

function AllDayItemButton({
  item,
  selected,
  onSelect,
  onLongPress,
}: {
  item: CalendarLensItem;
  selected: boolean;
  onSelect: (item: CalendarLensItem) => void;
  onLongPress?: (item: CalendarLensItem) => void;
}) {
  const press = useLongPressItem(item, onSelect, onLongPress);
  return (
    <button
      type="button"
      className="calendar-allday__item"
      data-origin={item.origin}
      data-layer={item.layer}
      data-kind={item.kind}
      data-selected={selected ? 'true' : undefined}
      aria-pressed={selected}
      aria-label={eventLabel(item)}
      {...press}
    >
      <span className="calendar-allday__glyph" data-layer={item.layer} aria-hidden="true" />
      {item.title}
    </button>
  );
}

function AllDayBand({
  items,
  selectedKey,
  onSelect,
  onLongPress,
  label = 'All day',
}: {
  items: CalendarLensItem[];
  selectedKey: string | null;
  onSelect: (item: CalendarLensItem) => void;
  onLongPress?: (item: CalendarLensItem) => void;
  label?: string;
}) {
  return (
    <div className="calendar-allday">
      <span className="calendar-allday__label">{label}</span>
      <div className="calendar-allday__items">
        {items.length === 0 ? <span className="calendar-allday__empty">—</span> : null}
        {items.map((item) => (
          <AllDayItemButton
            key={item.key}
            item={item}
            selected={selectedKey === item.key}
            onSelect={onSelect}
            onLongPress={onLongPress}
          />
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
  visible,
  clashKeys,
  onSelect,
  onMove,
  onLongPress,
  now,
}: {
  row: CalendarRow;
  workStartMins: number;
  workEndMins: number;
  selectedKey: string | null;
  visible: Set<CalendarLayer>;
  clashKeys?: Set<string>;
  onSelect: (item: CalendarLensItem) => void;
  onMove?: (item: CalendarLensItem, startMins: number) => void;
  onLongPress?: (item: CalendarLensItem) => void;
  now: Date;
}) {
  const { allDay, bands, markers, blocks } = splitItems(row.day, row.items, visible);
  const window = timelineWindow(
    [...blocks, ...markerWindow(markers)],
    workStartMins,
    workEndMins
  );
  const placed = layoutOverlaps(blocks);
  const inClash = (item: CalendarLensItem) => clashKeys?.has(item.key) ?? false;

  return (
    <section className="calendar-timeline" aria-label={`Timeline for ${row.day.key}`}>
      <DayBands items={bands} selectedKey={selectedKey} onSelect={onSelect} onLongPress={onLongPress} />
      {allDay.length ? (
        <AllDayBand items={allDay} selectedKey={selectedKey} onSelect={onSelect} onLongPress={onLongPress} />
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
              clash={inClash(placement.item.item)}
              onSelect={onSelect}
              onMove={onMove}
              onLongPress={onLongPress}
            />
          ))}
          {markers.map((marker) => (
            <TaskMarker
              key={marker.item.key}
              marker={marker}
              window={window}
              selected={selectedKey === marker.item.key}
              clash={inClash(marker.item)}
              variant="day"
              onSelect={onSelect}
              onLongPress={onLongPress}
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
  visible,
  clashKeys,
  onSelect,
  onMove,
  onLongPress,
  onOpenDay,
  now,
}: {
  rows: CalendarRow[];
  workStartMins: number;
  workEndMins: number;
  selectedKey: string | null;
  visible: Set<CalendarLayer>;
  clashKeys?: Set<string>;
  onSelect: (item: CalendarLensItem) => void;
  onMove?: (item: CalendarLensItem, startMins: number) => void;
  onLongPress?: (item: CalendarLensItem) => void;
  onOpenDay: (day: CalendarDay) => void;
  now: Date;
}) {
  const split = rows.map((row) => ({ row, ...splitItems(row.day, row.items, visible) }));
  const window = timelineWindow(
    [
      ...split.flatMap((entry) => entry.blocks),
      ...split.flatMap((entry) => markerWindow(entry.markers)),
    ],
    workStartMins,
    workEndMins
  );
  const hours = hoursBetween(window.startMins, window.endMins);
  const hasBands = split.some((entry) => entry.bands.length > 0);
  const inClash = (item: CalendarLensItem) => clashKeys?.has(item.key) ?? false;

  const windowMins = Math.max(60, workEndMins - workStartMins);
  return (
    <>
    <div className="calendar-week-list" role="list" aria-label="Week by day">
      {split.map(({ row }) => {
        const visibleItems = row.items.filter((item) => visible.has(item.layer)).sort(sortCalendarList);
        const percent = Math.min(100, Math.round((row.blockedMins / windowMins) * 100));
        const loadText = row.blockedMins
          ? `${fmtMins(row.blockedMins)} booked`
          : visibleItems.length
            ? `${visibleItems.length} ${visibleItems.length === 1 ? 'item' : 'items'}`
            : 'Free';
        return (
          <button
            key={row.day.key}
            type="button"
            role="listitem"
            className="calendar-week-list__day"
            data-today={row.day.isToday ? 'true' : undefined}
            data-clash={row.items.some((item) => inClash(item)) ? 'true' : undefined}
            aria-label={`Open ${row.day.date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}, ${loadText}`}
            onClick={() => onOpenDay(row.day)}
          >
            <span className="calendar-week-list__date">
              <span className="calendar-week-list__weekday">
                {row.day.date.toLocaleDateString('en-GB', { weekday: 'short' })}
              </span>
              <strong>{row.day.date.getDate()}</strong>
            </span>
            <span className="calendar-week-list__body">
              <span className="calendar-week-list__top">
                <span className="calendar-week-list__load">{loadText}</span>
                {row.blockedMins ? <span className="calendar-week-list__left">{fmtMins(Math.max(0, windowMins - row.blockedMins))} free</span> : null}
              </span>
              <span className="calendar-week-list__bar" aria-hidden="true">
                <i style={{ width: `${percent}%` }} />
              </span>
              {visibleItems.length ? (
                <span className="calendar-week-list__items">
                  {visibleItems.slice(0, 2).map((item) => (
                    <span key={item.key} className="calendar-week-list__item" data-layer={item.layer}>
                      <span className="calendar-week-list__time">
                        {item.kind === 'block' && !item.allDay ? clockLabel(item.startAt) : item.allDay ? 'All day' : item.kind === 'band' ? 'Job' : 'Task'}
                      </span>
                      {item.title}
                    </span>
                  ))}
                  {visibleItems.length > 2 ? <span className="calendar-week-list__more">+{visibleItems.length - 2} more</span> : null}
                </span>
              ) : (
                <span className="calendar-week-list__empty">Nothing planned.</span>
              )}
            </span>
          </button>
        );
      })}
    </div>
    <section className="calendar-week" aria-label="Week timetable">
      <div className="calendar-week__scroll">
        <div className="calendar-week__inner">
          <div className="calendar-week__head">
            <span className="calendar-week__corner" aria-hidden="true" />
            {split.map(({ row }) => {
              const clash = row.items.some((item) => inClash(item));
              return (
                <button
                  key={row.day.key}
                  type="button"
                  className="calendar-week__day"
                  data-today={row.day.isToday ? 'true' : undefined}
                  data-clash={clash ? 'true' : undefined}
                  aria-label={`Open ${row.day.date.toLocaleDateString('en-GB', {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                  })}${clash ? ', clash on this day' : ''}`}
                  onClick={() => onOpenDay(row.day)}
                >
                  <span className="calendar-week__weekday">
                    {row.day.date.toLocaleDateString('en-GB', { weekday: 'short' })}
                  </span>
                  <span className="calendar-week__date">{row.day.date.getDate()}</span>
                  {clash ? <span className="calendar-week__clash" aria-hidden="true" /> : null}
                </button>
              );
            })}
          </div>

          {hasBands ? (
            <div className="calendar-week__bands">
              <span className="calendar-week__corner calendar-week__corner--label">Jobs</span>
              {split.map(({ row, bands }) => (
                <div key={row.day.key} className="calendar-week__band-cell">
                  {bands.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      className="calendar-week__band"
                      data-layer={item.layer}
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
          ) : null}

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
                    data-layer={item.layer}
                    data-kind={item.kind}
                    data-selected={selectedKey === item.key ? 'true' : undefined}
                    aria-pressed={selectedKey === item.key}
                    aria-label={eventLabel(item)}
                    onClick={() => onSelect(item)}
                  >
                    <span className="calendar-allday__glyph" data-layer={item.layer} aria-hidden="true" />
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
            {split.map(({ row, blocks, markers }) => (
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
                    clash={inClash(placement.item.item)}
                    onSelect={onSelect}
                    onMove={onMove}
                    onLongPress={onLongPress}
                  />
                ))}
                {markers.map((marker) => (
                  <TaskMarker
                    key={marker.item.key}
                    marker={marker}
                    window={window}
                    selected={selectedKey === marker.item.key}
                    clash={inClash(marker.item)}
                    variant="week"
                    onSelect={onSelect}
                    onLongPress={onLongPress}
                  />
                ))}
                {row.day.isToday ? <NowLine window={window} now={now} /> : null}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
    </>
  );
}

/** Timed blocks first on a phone list; all-day bands and markers follow. */
export function sortCalendarList(a: CalendarLensItem, b: CalendarLensItem): number {
  const rank = (item: CalendarLensItem) => {
    if (item.kind === 'block' && !item.allDay) return 0;
    if (item.kind === 'marker') return 1;
    if (item.kind === 'block') return 2;
    return 3;
  };
  return rank(a) - rank(b) || a.startAt.getTime() - b.startAt.getTime() || a.title.localeCompare(b.title);
}

// Four layers need four places before the count, not three.
const MONTH_CHIP_LIMIT = 4;

function monthRank(item: CalendarLensItem): number {
  if (item.kind === 'band') return 0;
  if (item.kind === 'block') return 1;
  return 2;
}

function chipTime(item: CalendarLensItem): string {
  if (item.kind === 'band') return 'Job';
  return item.allDay ? '' : clockLabel(item.startAt);
}

function MonthChip({
  item,
  selected,
  onSelect,
  onLongPress,
}: {
  item: CalendarLensItem;
  selected: boolean;
  onSelect: (item: CalendarLensItem) => void;
  onLongPress?: (item: CalendarLensItem) => void;
}) {
  const press = useLongPressItem(item, onSelect, onLongPress);
  return (
    <button
      type="button"
      className={`calendar-month__chip calendar-month__chip--${item.kind}`}
      data-origin={item.origin}
      data-layer={item.layer}
      data-kind={item.kind}
      data-state={item.status}
      data-selected={selected ? 'true' : undefined}
      aria-pressed={selected}
      aria-label={eventLabel(item)}
      {...press}
    >
      <span className="calendar-month__chip-glyph" data-layer={item.layer} aria-hidden="true" />
      <span className="calendar-month__chip-time">{chipTime(item)}</span>
      <span className="calendar-month__chip-title">{item.title}</span>
    </button>
  );
}

export function MonthGrid({
  rows,
  selectedKey,
  selectedDayKey,
  visible,
  onSelect,
  onLongPress,
  onSelectDay,
  onOpenDay,
  onAddDay,
}: {
  rows: CalendarRow[];
  selectedKey: string | null;
  selectedDayKey?: string | null;
  visible: Set<CalendarLayer>;
  onSelect: (item: CalendarLensItem) => void;
  onLongPress?: (item: CalendarLensItem) => void;
  onSelectDay?: (day: CalendarDay) => void;
  onOpenDay: (day: CalendarDay) => void;
  onAddDay?: (dateKey: string) => void;
}) {
  const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const selectedRow = rows.find(({ day }) => day.key === selectedDayKey) ?? rows.find(({ day }) => day.inMonth) ?? rows[0];
  const selectedItems = selectedRow
    ? selectedRow.items.filter((item) => visible.has(item.layer)).sort(sortCalendarList)
    : [];
  return (
    <section className="calendar-month" aria-label="Month grid">
      <div className="calendar-month__main">
        <div className="calendar-month__weekdays" aria-hidden="true">
          {weekdays.map((weekday) => (
            <span key={weekday}>{weekday}</span>
          ))}
        </div>
        <div className="calendar-month__grid">
          {rows.map(({ day, items }) => {
            const ordered = items
              .filter((item) => visible.has(item.layer))
              .sort(
                (a, b) =>
                  monthRank(a) - monthRank(b) ||
                  a.startAt.getTime() - b.startAt.getTime() ||
                  a.title.localeCompare(b.title)
              );
            const shown = ordered.slice(0, MONTH_CHIP_LIMIT);
            const hidden = ordered.length - shown.length;
            const isSelected = selectedDayKey === day.key;
            return (
              <div
                key={day.key}
                className="calendar-month__cell"
                data-outside={!day.inMonth ? 'true' : undefined}
                data-today={day.isToday ? 'true' : undefined}
                data-selected={isSelected ? 'true' : undefined}
                data-weekend={
                  day.date.getDay() === 0 || day.date.getDay() === 6 ? 'true' : undefined
                }
              >
                <button
                  type="button"
                  className="calendar-month__date"
                  aria-pressed={isSelected}
                  aria-label={`${isSelected ? 'Open' : 'Select'} ${day.date.toLocaleDateString('en-GB', {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                  })}`}
                  onClick={() => {
                    if (isSelected) onOpenDay(day);
                    else onSelectDay?.(day);
                  }}
                >
                  {day.date.getDate()}
                </button>
                <div className="calendar-month__chips">
                  {shown.map((item) => (
                    <MonthChip
                      key={item.key}
                      item={item}
                      selected={selectedKey === item.key}
                      onSelect={onSelect}
                      onLongPress={onLongPress}
                    />
                  ))}
                  {hidden > 0 ? (
                    <button
                      type="button"
                      className="calendar-month__more"
                      aria-label={`Show all ${ordered.length} commitments on ${day.date.toLocaleDateString(
                        'en-GB',
                        { weekday: 'long', day: 'numeric', month: 'long' }
                      )}`}
                      onClick={() => {
                        onSelectDay?.(day);
                      }}
                    >
                      +{hidden} more
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {selectedRow ? (
        <aside className="calendar-month__day" aria-label={`Selected day ${selectedRow.day.key}`}>
          <header className="calendar-month__day-head">
            <div>
              <p className="calendar-month__day-kicker">Selected day</p>
              <h2>{selectedRow.day.date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' })}</h2>
            </div>
            <button
              type="button"
              className="calendar-month__open"
              onClick={() => onOpenDay(selectedRow.day)}
            >
              Open day
            </button>
          </header>
          <p className="calendar-month__day-read">
            {selectedRow.blockedMins ? `${fmtMins(selectedRow.blockedMins)} committed` : 'No hours booked'}
            {selectedItems.length ? ` · ${selectedItems.length} ${selectedItems.length === 1 ? 'item' : 'items'}` : ''}
          </p>
          {selectedItems.length ? (
            <div className="calendar-month__day-list">
              {selectedItems.slice(0, 8).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className="calendar-month__day-item"
                  data-layer={item.layer}
                  data-selected={selectedKey === item.key ? 'true' : undefined}
                  onClick={() => onSelect(item)}
                >
                  <span className="calendar-month__day-time">
                    {item.kind === 'block' && !item.allDay ? clockLabel(item.startAt) : item.allDay ? 'All day' : item.kind === 'band' ? 'Job' : 'Task'}
                  </span>
                  <span className="calendar-month__day-title">{item.title}</span>
                </button>
              ))}
              {selectedItems.length > 8 ? (
                <button type="button" className="calendar-month__day-more" onClick={() => onOpenDay(selectedRow.day)}>
                  +{selectedItems.length - 8} more in this day
                </button>
              ) : null}
            </div>
          ) : (
            <p className="calendar-month__day-empty">Nothing planned. Tap Open day or add one to this day.</p>
          )}
          {onAddDay ? (
            <button type="button" className="calendar-month__add" onClick={() => onAddDay(selectedRow.day.key)}>
              Add to this day
            </button>
          ) : null}
        </aside>
      ) : null}
    </section>
  );
}
