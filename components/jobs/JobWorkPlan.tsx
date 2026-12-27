'use client';

import SharedEmptyState from '@/components/SharedEmptyState';

import type { Subtask, Task } from '@/lib/taskTypes';
import { getTaskReadiness, taskReadinessMap } from '@/lib/taskReadiness';
import type { JobTaskGroup } from '@/lib/jobUtils';
import { TaskCard } from '@/components/TaskCard';
import { CheckIcon } from '@/components/icons';
import { RollingLabel } from '@/lib/ui/motion';

export type JobWorkPlanProps = {
  isDesktop: boolean;
  tasks: Task[];
  groups: JobTaskGroup[];
  doneTasks: Task[];
  subtasksByTask: Record<string, Subtask[]>;
  anyActive: boolean;
  openTaskId: string | null;
  expandedId: string | null;
  doneOpen: boolean;
  onToggleDone: () => void;
  onAddTask: () => void;
  onSetExpandedId: (id: string | null) => void;
  onSetOpenTaskId: (id: string | null) => void;
  remainingForTask: (task: Task) => number;
  onComplete: (id: string) => void;
  onStart: (id: string) => void;
  onStop: (id: string) => void;
  onToggleSubtaskDone: (subtaskId: string, taskId: string, current: boolean) => void;
  onSaveInfo: (id: string, info: string) => void;
};

/** Canonical task plan for a Job; task actions remain owned by the task domain. */
export default function JobWorkPlan(props: JobWorkPlanProps) {
  const {
    isDesktop,
    tasks,
    groups,
    doneTasks,
    subtasksByTask,
    anyActive,
    openTaskId,
    expandedId,
    doneOpen,
    onToggleDone,
    onAddTask,
    onSetExpandedId,
    onSetOpenTaskId,
    remainingForTask,
    onComplete,
    onStart,
    onStop,
    onToggleSubtaskDone,
    onSaveInfo,
  } = props;

  const readinessById = taskReadinessMap([...tasks, ...doneTasks]);

  if (tasks.length === 0) {
    return (
      <SharedEmptyState
        className="ins-detail-empty"
        title="No tasks on this job yet."
        description="Add the first task for this job. It will show on Today when it is due."
        action={<button type="button" className="btn btn-steel" onClick={onAddTask}>Add a task</button>}
      />
    );
  }

  return (
    <div className="task-list ins-detail-section ins-detail-section--tasks">
      <div className="ins-detail-section__header">
        <h2 className="ins-detail-section__title">Tasks</h2>
        <span className="ins-detail-section__meta">{tasks.filter((task) => task.status !== 'done').length} open</span>
        <button type="button" className="btn btn-steel" data-walkthrough="job-add-task" onClick={onAddTask}><RollingLabel label="Add task" /></button>
      </div>
      {groups.map((group) => (
        <div key={group.label}>
          <div className="job-group-label">{group.label}</div>
          {group.tasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              readiness={getTaskReadiness(task, { tasksById: readinessById })}
              remainingForThis={remainingForTask(task)}
              liveLogged={
                task.status === 'active' && task.started_at
                  ? task.logged_mins + (Date.now() - new Date(task.started_at).getTime()) / 60000
                  : task.logged_mins
              }
              overCap={false}
              anyActive={anyActive}
              subs={subtasksByTask[task.id] || []}
              learnedHint={null}
              jobLabel={null}
              expanded={isDesktop ? openTaskId === task.id : expandedId === task.id}
              onToggleExpand={() => {
                if (isDesktop) {
                  onSetExpandedId(null);
                  onSetOpenTaskId(openTaskId === task.id ? null : task.id);
                } else {
                  onSetExpandedId(expandedId === task.id ? null : task.id);
                }
              }}
              onOpenDetails={() => {
                onSetExpandedId(null);
                onSetOpenTaskId(task.id);
              }}
              onComplete={onComplete}
              onStart={onStart}
              onStop={onStop}
              onToggleSubtaskDone={onToggleSubtaskDone}
              onSaveInfo={onSaveInfo}
            />
          ))}
        </div>
      ))}
      {doneTasks.length > 0 && (
        <div>
          <button
            type="button"
            className="job-group-label job-group-toggle"
            onClick={onToggleDone}
          >
            Done · {doneTasks.length}
          </button>
          {doneOpen && doneTasks.map((task) => (
            <div key={task.id} className="job-row completed" style={{ opacity: 0.7 }}>
              <div className="job-row-top">
                <span className="job-row-name">{task.text}</span>
                <span className="job-row-done-mark" aria-label="Complete"><CheckIcon done /></span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
