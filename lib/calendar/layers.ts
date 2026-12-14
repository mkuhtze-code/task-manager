/**
 * Calendar layers and the fit read.
 *
 * Patterns that work in mature calendars:
 * - Outlook and Google Calendar let a person switch one source at a time.
 * - Fantastical and Amie draw tasks as small markers, not false time blocks.
 * - Motion and Reclaim draw a dated job as a band, a commitment without hours.
 *
 * Dokkit keeps its own rule: the switches only change the drawing. The fit read
 * always counts every layer, so hiding a task cannot hide a clash.
 */

import type { CalendarLensItem } from '@/lib/calendar/lens';

export const CALENDAR_LAYERS = ['tasks', 'meetings', 'jobs', 'external'] as const;

export type CalendarLayer = (typeof CALENDAR_LAYERS)[number];

export const LAYER_META: Record<CalendarLayer, { label: string; form: string }> = {
  tasks: { label: 'Tasks', form: 'Markers' },
  meetings: { label: 'Meetings', form: 'Blocks' },
  jobs: { label: 'Jobs', form: 'Date bands' },
  external: { label: 'External', form: 'Read-only' },
};

export type CalendarClash = {
  id: string;
  date: string;
  startAt: Date;
  /** Minutes when two commitments claim the same person. */
  minutes: number;
  items: CalendarLensItem[];
  /** A plain sentence that names the impossible pair. */
  summary: string;
};

export type CalendarFitRow = {
  date: string;
  blockedMins: number;
  items: CalendarLensItem[];
};

export type CalendarFit = {
  blockedMins: number;
  commitmentCount: number;
  counts: Record<CalendarLayer, number>;
  clashes: CalendarClash[];
  /** Every key in a clash, so the drawings mark the same items. */
  clashKeys: Set<string>;
  /** Layers whose read failed. Their count is unknown, not zero. */
  unavailable: CalendarLayer[];
};

function emptyCounts(): Record<CalendarLayer, number> {
  return { tasks: 0, meetings: 0, jobs: 0, external: 0 };
}

function clock(date: Date): string {
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const suffix = hours >= 12 ? 'p' : 'a';
  const hour = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour}:${String(minutes).padStart(2, '0')}${suffix}`;
}

function range(item: CalendarLensItem): string {
  return `${clock(item.startAt)}–${clock(item.endAt)}`;
}

/** "Tasks", or "Tasks and Jobs". */
export function layerLabels(layers: CalendarLayer[]): string {
  const labels = layers.map((layer) => LAYER_META[layer].label);
  if (labels.length <= 1) return labels[0] ?? '';
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}

/** A short note naming the layers that did not load. Null when all loaded. */
export function partialNote(fit: CalendarFit): string | null {
  if (fit.unavailable.length === 0) return null;
  return `${layerLabels(fit.unavailable)} did not load`;
}

/**
 * A sentence a person can act on. The marker case is the one that matters:
 * a task has a time, not a duration, so the double-booking runs from that time
 * to the end of the block it sits inside.
 */
function summaryFor(items: CalendarLensItem[]): string {
  const marker = items.find((item) => item.kind === 'marker' && !item.allDay);
  if (marker) {
    const around = items.find(
      (item) =>
        item.kind === 'block' &&
        !item.allDay &&
        marker.startAt.getTime() >= item.startAt.getTime() &&
        marker.startAt.getTime() < item.endAt.getTime()
    );
    if (around) {
      return `${around.title} runs ${range(around)} and ${marker.title} needs you at ${clock(
        marker.startAt
      )}.`;
    }
  }

  const blocks = items.filter((item) => item.kind === 'block' && !item.allDay);
  return `${blocks[0].title} runs ${range(blocks[0])} and ${blocks[1].title} runs ${range(
    blocks[1]
  )}.`;
}

/**
 * Minutes when two commitments hold the same clock time. A block holds its
 * span; a marker holds the time from its minute to the end of the block it sits
 * inside. One sweep counts the overlap once, however many commitments meet.
 */
function doubleBookedMinutes(blocks: CalendarLensItem[], markers: CalendarLensItem[]): number {
  const edges: Array<{ at: number; delta: number }> = [];
  for (const block of blocks) {
    edges.push({ at: block.startAt.getTime(), delta: 1 });
    edges.push({ at: block.endAt.getTime(), delta: -1 });
  }
  for (const marker of markers) {
    const around = blocks.find(
      (block) =>
        marker.startAt.getTime() >= block.startAt.getTime() &&
        marker.startAt.getTime() < block.endAt.getTime()
    );
    if (!around) continue;
    edges.push({ at: marker.startAt.getTime(), delta: 1 });
    edges.push({ at: around.endAt.getTime(), delta: -1 });
  }

  // A closing edge comes before an opening edge at the same minute, so
  // back-to-back blocks never read as an overlap.
  edges.sort((a, b) => a.at - b.at || a.delta - b.delta);

  let active = 0;
  let from = 0;
  let total = 0;
  for (const edge of edges) {
    if (active >= 2) total += edge.at - from;
    active += edge.delta;
    from = edge.at;
  }
  return Math.round(total / 60000);
}

/**
 * Finds every clash on one day. Only real clock commitments take part:
 * meetings and external blocks, plus a task marker with a set time.
 * Two markers at the same minute are a "which first" question, not a
 * double-booking, so they do not raise a clash.
 */
export function findDayClashes(items: CalendarLensItem[], date: string): CalendarClash[] {
  const blocks = items
    .filter(
      (item) => item.kind === 'block' && !item.allDay && item.endAt > item.startAt
    )
    .sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
  const markers = items.filter((item) => item.kind === 'marker' && !item.allDay);

  // Blocks join one group while they overlap the group's furthest end. A
  // timed marker joins the group of the block that contains its minute.
  const groups: Array<{ blocks: CalendarLensItem[]; markers: CalendarLensItem[]; end: number }> =
    [];
  for (const block of blocks) {
    const last = groups[groups.length - 1];
    if (last && block.startAt.getTime() < last.end) {
      last.blocks.push(block);
      last.end = Math.max(last.end, block.endAt.getTime());
    } else {
      groups.push({ blocks: [block], markers: [], end: block.endAt.getTime() });
    }
  }

  for (const marker of markers) {
    const at = marker.startAt.getTime();
    const group = groups.find(
      (candidate) => at >= candidate.blocks[0].startAt.getTime() && at < candidate.end
    );
    if (group) group.markers.push(marker);
  }

  const clashes: CalendarClash[] = [];
  for (const group of groups) {
    if (group.blocks.length < 2 && group.markers.length === 0) continue;
    const minutes = doubleBookedMinutes(group.blocks, group.markers);
    if (minutes <= 0) continue;
    const groupItems = [...group.blocks, ...group.markers].sort(
      (a, b) => a.startAt.getTime() - b.startAt.getTime()
    );
    clashes.push({
      id: `${date}:${group.blocks[0].key}`,
      date,
      startAt: group.blocks[0].startAt,
      minutes,
      items: groupItems,
      summary: summaryFor(groupItems),
    });
  }

  return clashes.sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
}

/**
 * The period read. It takes every row, never the visible set, so a hidden
 * layer keeps its count and its clashes. A layer whose read failed is named,
 * so the numbers are not read as a complete account.
 */
export function buildCalendarFit(
  rows: CalendarFitRow[],
  unavailable: CalendarLayer[] = []
): CalendarFit {
  const counts = emptyCounts();
  let commitmentCount = 0;
  let blockedMins = 0;
  const clashes: CalendarClash[] = [];

  for (const row of rows) {
    blockedMins += row.blockedMins;
    for (const item of row.items) {
      counts[item.layer] += 1;
      commitmentCount += 1;
    }
    clashes.push(...findDayClashes(row.items, row.date));
  }

  return {
    blockedMins,
    commitmentCount,
    counts,
    clashes,
    clashKeys: new Set(clashes.flatMap((clash) => clash.items.map((item) => item.key))),
    unavailable,
  };
}
