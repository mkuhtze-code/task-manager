'use client';

import { Fragment, type ComponentProps, type MutableRefObject, type ReactNode } from 'react';
import { TaskCard } from '@/components/TaskCard';
import { TravelLeg } from '@/components/TravelLeg';
import { fmtMins } from '@/lib/timeFormat';
import type { Task } from '@/lib/taskTypes';

type TaskCardActions = Pick<
  ComponentProps<typeof TaskCard>,
  'onComplete' | 'onStart' | 'onStop' | 'onToggleSubtaskDone' | 'onSaveInfo'
> & {
  onToggleExpand: (taskId: string) => void;
  onOpenDetails: (taskId: string) => void;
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
  subs: ComponentProps<typeof TaskCard>['subs'];
  learnedHint: string | null;
  learnedPlanMins: number | null;
  jobLabel: string | null;
  expanded: boolean;
  isLocated: boolean;
  locatedIdx: number;
};

type TodayTaskRowsProps = TaskCardActions & {
  rows: TodayTaskRowModel[];
  renderInlineActions?: (taskId: string) => ReactNode;
  selectedTaskId?: string | null;
  compactActionMode?: boolean;
  geoAware: boolean;
  driveFromBaseMins: number;
  originLabel: string;
  returnLabel: string | null;
  locatedInOrder: Task[];
  orderedIds: string[];
  sortMode: string;
  rowElsRef: MutableRefObject<Record<string, HTMLDivElement | null>>;
  dragRowStyle: (index: number, taskId: string) => React.CSSProperties;
  handleDragHandlePointerDown: (event: React.PointerEvent, taskId: string, orderedIds: string[]) => void;
  handleDragHandlePointerMove: (event: React.PointerEvent) => void;
  handleDragHandlePointerUp: () => void;
};

export function TodayTaskRows({
  rows,
  renderInlineActions,
  selectedTaskId,
  compactActionMode = false,
  geoAware,
  driveFromBaseMins,
  originLabel,
  returnLabel,
  locatedInOrder,
  orderedIds,
  sortMode,
  rowElsRef,
  dragRowStyle,
  handleDragHandlePointerDown,
  handleDragHandlePointerMove,
  handleDragHandlePointerUp,
  onToggleExpand,
  onOpenDetails,
  onComplete,
  onStart,
  onStop,
  onToggleSubtaskDone,
  onSaveInfo,
}: TodayTaskRowsProps) {
  return (
    <>
      {rows.map((row) => {
        const { task, index, isLocated, locatedIdx } = row;
        const dragHandleProps = sortMode === 'manual' && task.time_role !== 'conditional'
          ? {
              onPointerDown: (event: React.PointerEvent) => handleDragHandlePointerDown(event, task.id, orderedIds),
              onPointerMove: handleDragHandlePointerMove,
              onPointerUp: handleDragHandlePointerUp,
            }
          : undefined;
        return (
          <Fragment key={task.id}>
            {!compactActionMode && geoAware && isLocated && locatedIdx === 0 && driveFromBaseMins > 0 && (
              <TravelLeg label={fmtMins(driveFromBaseMins)} detail={`Drive from ${originLabel}`} />
            )}
            <div
              className={compactActionMode
                ? `today-day-object__task-mark${selectedTaskId === task.id ? ' is-selected' : ''}`
                : 'experience-work-stream__item' + (row.sequentialFit === 'past' ? ' is-past-fit' : '')}
              data-work-state={task.status === 'active' ? 'active' : task.status === 'done' ? 'complete' : 'open'}
              ref={(element) => { rowElsRef.current[task.id] = element; }}
              style={dragRowStyle(index, task.id)}
            >
              {compactActionMode ? (
                <>
                  <button
                    type="button"
                    className="today-day-object__task-mark-button"
                    onClick={() => onToggleExpand(task.id)}
                    aria-pressed={selectedTaskId === task.id}
                    aria-controls={selectedTaskId === task.id ? `today-item-actions-${task.id}` : undefined}
                  >
                    <span className="today-day-object__task-state" aria-hidden="true" />
                    <span className="today-day-object__task-title">{task.text}</span>
                    {task.status === 'active' ? <span className="today-day-object__task-state-label">ACTIVE</span> : null}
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
                </>
              ) : (
                <TaskCard
                  task={task}
                  remainingForThis={row.remainingForThis}
                  liveLogged={row.liveLogged}
                  overCap={row.overCap}
                  sequentialFit={row.sequentialFit}
                  dueLabel={row.dueLabel}
                  fitLabel={row.fitLabel}
                  fitReason={row.fitReason}
                  anyActive={row.anyActive}
                  subs={row.subs}
                  learnedHint={row.learnedHint}
                  learnedPlanMins={row.learnedPlanMins}
                  jobLabel={row.jobLabel}
                  expanded={row.expanded}
                  ariaExpanded={row.expanded}
                  ariaControls={selectedTaskId === task.id ? `today-item-actions-${task.id}` : undefined}
                  onToggleExpand={() => onToggleExpand(task.id)}
                  onOpenDetails={() => onOpenDetails(task.id)}
                  onComplete={onComplete}
                  onStart={task.time_role === 'conditional' ? () => undefined : onStart}
                  onStop={onStop}
                  onToggleSubtaskDone={onToggleSubtaskDone}
                  onSaveInfo={onSaveInfo}
                  dragHandleProps={dragHandleProps}
                />
              )}
            </div>
            {renderInlineActions?.(task.id)}
            {!compactActionMode && geoAware && isLocated && task.drive_mins_to_next > 0 && (
              <TravelLeg
                label={fmtMins(task.drive_mins_to_next)}
                detail={
                  locatedIdx === locatedInOrder.length - 1
                    ? `Back to ${returnLabel ?? originLabel}`
                    : locatedInOrder[locatedIdx + 1]
                      ? `To ${locatedInOrder[locatedIdx + 1].text}`
                      : 'To next stop'
                }
              />
            )}
          </Fragment>
        );
      })}
    </>
  );
}
