'use client';

import { fmtMins } from '@/lib/timeFormat';

export type TodayLandscapeNext = {
  id: string;
  title: string;
  meta: string;
} | null;

/**
 * Right-hand working pane for Today in phone landscape.
 * When a task is selected, TaskDetailSheet portals into the slot above the
 * capture bar. When nothing is selected, the pane shows what is next.
 * Capture is always pinned to the bottom of this pane, never over a row.
 */
export default function TodayLandscapePane({
  hasSelection,
  next,
  taskCount,
  onCapture,
}: {
  hasSelection: boolean;
  next: TodayLandscapeNext;
  taskCount: number;
  onCapture: () => void;
}) {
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
