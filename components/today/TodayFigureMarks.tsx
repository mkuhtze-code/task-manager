'use client';

import { Fragment, type MutableRefObject, type ReactNode } from 'react';
import { isPushedTaskWaiting, isWaitingForTrigger, type Subtask, type Task } from '@/lib/taskTypes';
import type { NextTaskEvidence } from '@/lib/nextTaskRules';

export type TodayTaskRowEvidence = NextTaskEvidence & {
  isNext: boolean;
  nextAfterLabel: string | null;
};

export type TodayTaskRowModel = {
  task: Task;
  index: number;
  remainingForThis: number;
  liveLogged: number;
  overCap: boolean;
  sequentialFit: 'in' | 'past' | 'unknown_estimate';
  dueLabel: string | null;
  fitLabel: string | null;
  fitReason: string | null;
  anyActive: boolean;
  subs: Subtask[];
  learnedHint: string | null;
  learnedPlanMins: number | null;
  jobLabel: string | null;
  expanded: boolean;
  isLocated: boolean;
  locatedIdx: number;
  nextEvidence?: TodayTaskRowEvidence | null;
};

export type TodayFigureMarksProps = {
  rows: TodayTaskRowModel[];
  renderInlineActions?: (taskId: string) => ReactNode;
  selectedTaskId?: string | null;
  onToggleExpand: (taskId: string) => void;
  sortMode: string;
  orderedIds: string[];
  rowElsRef: MutableRefObject<Record<string, HTMLDivElement | null>>;
  dragRowStyle: (index: number, taskId: string) => React.CSSProperties;
  handleDragHandlePointerDown: (event: React.PointerEvent, taskId: string, orderedIds: string[]) => void;
  handleDragHandlePointerMove: (event: React.PointerEvent) => void;
  handleDragHandlePointerUp: () => void;
};

/** Figure-native task marks; list and travel presentation are intentionally excluded. */
export function TodayFigureMarks({
  rows,
  renderInlineActions,
  selectedTaskId,
  onToggleExpand,
  sortMode,
  orderedIds,
  rowElsRef,
  dragRowStyle,
  handleDragHandlePointerDown,
  handleDragHandlePointerMove,
  handleDragHandlePointerUp,
}: TodayFigureMarksProps) {
  return (
    <>
      {rows.map(({ task, index }) => {
        const dragHandleProps = sortMode === 'manual' && !isWaitingForTrigger(task)
          ? {
              onPointerDown: (event: React.PointerEvent) => handleDragHandlePointerDown(event, task.id, orderedIds),
              onPointerMove: handleDragHandlePointerMove,
              onPointerUp: handleDragHandlePointerUp,
            }
          : undefined;
        return (
          <Fragment key={task.id}>
            <div
              className={`today-day-object__task-mark${selectedTaskId === task.id ? ' is-selected' : ''}`}
              data-work-state={task.status === 'active' ? 'active' : task.status === 'done' ? 'complete' : 'open'}
              ref={(element) => { rowElsRef.current[task.id] = element; }}
              style={dragRowStyle(index, task.id)}
              data-testid="today-figure-task-mark"
            >
              <button
                type="button"
                className="today-day-object__task-mark-button"
                onClick={() => onToggleExpand(task.id)}
                aria-pressed={selectedTaskId === task.id}
                aria-controls={selectedTaskId === task.id ? `today-item-actions-${task.id}` : undefined}
              >
                <span className="today-day-object__task-state" aria-hidden="true" />
                {isPushedTaskWaiting(task) ? <span className="today-day-object__task-new">NEW</span> : null}
                <span className="today-day-object__task-title">{task.text}</span>
                {isPushedTaskWaiting(task) ? <span className="today-day-object__task-waiting">Waiting</span> : null}
                {task.status === 'active' ? <span className="today-day-object__task-state-label">RUNNING</span> : null}
              </button>
              {dragHandleProps ? (
                <button
                  type="button"
                  className="today-day-object__reorder-mark"
                  aria-label={`Reorder ${task.text}`}
                  onPointerDown={dragHandleProps.onPointerDown}
                  onPointerMove={dragHandleProps.onPointerMove}
                  onPointerUp={dragHandleProps.onPointerUp}
                >⠿</button>
              ) : null}
            </div>
            {renderInlineActions?.(task.id)}
          </Fragment>
        );
      })}
    </>
  );
}
