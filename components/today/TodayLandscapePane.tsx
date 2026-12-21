'use client';

import { useState } from 'react';
import { fmtMins } from '@/lib/timeFormat';
import {
  fmtClock24,
  type DayDialSegment,
  type DayDialTaskItem,
} from '@/lib/today/dayDial';

export type TodayLandscapeNext = {
  id: string;
  title: string;
  meta: string;
} | null;

export type TodayLandscapeGap = {
  segment: DayDialSegment;
  candidates: DayDialTaskItem[];
  shortest: DayDialTaskItem | null;
} | null;

/**
 * Right-hand working pane for Today in phone landscape.
 * When a task is selected, TaskDetailSheet portals into the slot above the
 * capture bar. When a free gap is selected on the ring, it shows what fits
 * and can be pulled in from here. When nothing is selected, the pane shows
 * what is next. Capture is always pinned to the bottom of this pane, never
 * over a row.
 */
export default function TodayLandscapePane({
  hasSelection,
  taskSelected = false,
  gap = null,
  onPullTaskIntoGap,
  next,
  taskCount,
  onCapture,
}: {
  hasSelection: boolean;
  taskSelected?: boolean;
  gap?: TodayLandscapeGap;
  onPullTaskIntoGap?: (taskId: string, startMs: number) => Promise<boolean | void> | boolean | void;
  next: TodayLandscapeNext;
  taskCount: number;
  onCapture: () => void;
}) {
  const [pullingId, setPullingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function pullIntoGap(task: DayDialTaskItem) {
    if (!gap || !onPullTaskIntoGap || pullingId) return;
    setPullingId(task.id);
    setError(null);
    try {
      const result = await onPullTaskIntoGap(task.id, gap.segment.startMs);
      if (result === false) {
        setError('Could not move this task into the gap. Its old time was kept.');
      }
    } catch {
      setError('Could not move this task into the gap. Its old time was kept.');
    } finally {
      setPullingId(null);
    }
  }

  return (
    <aside className="today-landscape-pane" aria-label="Today side pane" data-testid="today-landscape-pane">
      <div className={`today-landscape-pane__body${hasSelection ? ' has-selection' : ''}`}>
        {!hasSelection ? (
          <div className="today-landscape-empty" data-testid="today-landscape-next">
            <p className="today-landscape-empty__eyebrow">Today · {taskCount ? `${taskCount} ${taskCount === 1 ? 'item' : 'items'}` : 'Open day'}</p>
            {next ? (
              <>
                <span className="today-landscape-empty__label">Next up</span>
                <h2>{next.title}</h2>
                {next.meta ? <p className="today-landscape-empty__meta">{next.meta}</p> : null}
              </>
            ) : (
              <>
                <h2>Nothing queued</h2>
                <p className="today-landscape-empty__meta">Tap a task or meeting on the left to see it here, or capture something new.</p>
              </>
            )}
            <p className="today-landscape-empty__hint">Select an item on the left to open its details and quick actions here.</p>
          </div>
        ) : null}
        {gap && !taskSelected ? (
          <section className="today-landscape-gap" data-testid="today-landscape-gap" aria-label="Free gap details">
            <header className="today-landscape-gap__head">
              <p className="today-landscape-gap__eyebrow">Free gap</p>
              <h2>{fmtClock24(gap.segment.startMs)}–{fmtClock24(gap.segment.endMs)}</h2>
              <p className="today-landscape-gap__meta">{fmtMins(gap.segment.minutes)} free in the day plan</p>
            </header>
            {gap.candidates.length > 0 ? (
              <div className="today-landscape-gap__section">
                <h3>Fits in this gap <span>{gap.candidates.length}</span></h3>
                <div className="today-landscape-gap__rows">
                  {gap.candidates.map((task) => (
                    <div key={task.id} className="today-landscape-gap__row">
                      <span className="today-landscape-gap__row-copy"><strong>{task.title}</strong></span>
                      <span className="today-landscape-gap__row-meta">{fmtMins(task.minutes)}</span>
                      {onPullTaskIntoGap ? (
                        <button
                          type="button"
                          className="btn btn-primary today-landscape-gap__pull"
                          disabled={pullingId === task.id}
                          onClick={() => void pullIntoGap(task)}
                          aria-label={`Put ${task.title} in this gap`}
                        >
                          {pullingId === task.id ? 'Adding…' : 'Put in gap'}
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="today-landscape-gap__empty">
                {gap.shortest
                  ? `Nothing fits. The shortest open task is ${gap.shortest.title} (${fmtMins(gap.shortest.minutes)}).`
                  : 'No open task fits in this gap.'}
              </p>
            )}
            {error ? <p className="today-landscape-gap__error" role="alert">{error}</p> : null}
            <p className="today-landscape-gap__hint">Tap a booked block on the ring to open it. Tap another gap to switch.</p>
          </section>
        ) : null}
        <div id="today-landscape-detail-slot" className="today-landscape-detail-slot" />
      </div>
      <div className="today-landscape-capture">
        <button type="button" className="btn btn-primary today-landscape-capture__button" onClick={onCapture}>
          <span aria-hidden="true">+</span> Capture
        </button>
      </div>
    </aside>
  );
}
