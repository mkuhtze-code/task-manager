import type { TodayTaskRowModel } from '@/components/today/TodayFigureMarks';
import { fmtMins, localDateStr } from '@/lib/timeFormat';
import { assignSequentialFit, type SequentialFitEodPolicy } from '@/lib/today/sequentialFit';
import {
  hasMeaningfulDivergence,
  suggestEstimate,
} from '@/lib/taskIntelligence';
import type { Task, Subtask } from '@/lib/taskTypes';
import { getTaskReadiness, taskReadinessMap } from '@/lib/taskReadiness';
import type { Job } from '@/lib/jobTypes';
import type { LiveDayPlan } from '@/lib/thinking/v3/liveDay';
import type { NextWorkProjection } from '@/lib/nextTaskRules';

type DeriveTodayTaskRowsInput = {
  ordered: Task[];
  visibleTasks: Task[];
  subtasksByTask: Record<string, Subtask[]>;
  learnedSuggestions: Map<string, ReturnType<typeof suggestEstimate>>;
  taskCapacity: number;
  eodPolicy?: SequentialFitEodPolicy;
  remainingForTask: (task: Task) => number;
  effectiveRemainingForTask: (task: Task) => number;
  liveDayPlan: LiveDayPlan;
  nextWork?: NextWorkProjection | null;
  locatedIndexById: Record<string, number>;
  isRouteStop: (task: Task) => boolean;
  jobs: Job[];
  isDesktop: boolean;
  openTaskId: string | null;
  expandedId: string | null;
};

/**
 * Build the presentation-facing task rows for Today.
 * This is a projection only: ordering, fit decisions and task state remain
 * owned by their existing engines and the page's action handlers.
 */
export function deriveTodayTaskRowModels({
  ordered,
  visibleTasks,
  subtasksByTask,
  learnedSuggestions,
  taskCapacity,
  eodPolicy = 'allow_start_carry',
  remainingForTask,
  effectiveRemainingForTask,
  liveDayPlan,
  nextWork = null,
  locatedIndexById,
  isRouteStop,
  jobs,
  isDesktop,
  openTaskId,
  expandedId,
}: DeriveTodayTaskRowsInput): TodayTaskRowModel[] {
  let cumulative = 0;
  const todayStr = localDateStr(new Date());
  const visibleTaskIds = new Set(visibleTasks.map((task) => task.id));
  const readinessById = taskReadinessMap([...ordered, ...visibleTasks]);
  const readinessFor = (task: Task) => getTaskReadiness(task, { tasksById: readinessById });
  const taskTitleById = new Map(ordered.map((task) => [task.id, task.text] as const));
  const capacityRemainingById = new Map(
    ordered.map((task) => [task.id, effectiveRemainingForTask(task)] as const)
  );
  const fitById = new Map(
    assignSequentialFit(
      ordered.filter((task) => readinessFor(task).ready && visibleTaskIds.has(task.id)),
      taskCapacity,
      (task) => task.estimate_mins > 0 ? capacityRemainingById.get(task.id) ?? 0 : 0,
      eodPolicy
    ).map((result) => [result.taskId, result.fit] as const)
  );
  const anyActive = visibleTasks.some(
    (task) => task.status === 'active' && readinessFor(task).ready && task.estimate_mins > 0
  );

  return ordered.map((task, index) => {
    const remainingForThis = remainingForTask(task);
    const participatesInTodayDemand = visibleTaskIds.has(task.id);
    const readiness = readinessFor(task);
    const waiting = readiness.blocked;
    if (!waiting && participatesInTodayDemand) cumulative += capacityRemainingById.get(task.id) ?? 0;
    // The live-day planner is the authoritative fit answer: it applies the
    // contextual selection and contiguous free-window constraints together.
    // Keep the old cut-line only as a defensive fallback if a row is absent
    // from the planner projection (e.g. a transiently filtered task).
    const plannedFit = liveDayPlan.byId[task.id];
    const sequentialFit = waiting
      ? 'in'
      : task.estimate_mins <= 0
        ? 'unknown_estimate'
        : plannedFit
        ? liveDayPlan.fitsIds.includes(task.id) ? 'in' : 'past'
        : fitById.get(task.id) ?? 'unknown_estimate';
    const overCap = participatesInTodayDemand && !waiting && task.estimate_mins > 0
      && (plannedFit ? liveDayPlan.overflowIds.includes(task.id) : cumulative > taskCapacity);
    const dueLabel = task.status === 'done'
      ? null
      : task.due_date && task.due_date < todayStr
        ? 'Overdue'
        : (task.due_today || task.due_date === todayStr)
          ? 'Due today'
          : null;
    const subs = subtasksByTask[task.id] || [];
    let liveLogged = task.logged_mins;
    if (task.status === 'active' && task.started_at) {
      liveLogged += (Date.now() - new Date(task.started_at).getTime()) / 60000;
    }

    // Reuse the suggestion already computed by the shared intelligence
    // projection; don't rescan task history during every Today clock render.
    const suggestion = learnedSuggestions.get(task.id) ?? null;
    const learnedHint =
      !waiting && suggestion && hasMeaningfulDivergence(task.estimate_mins, suggestion.suggestedMins)
        ? fmtMins(suggestion.suggestedMins)
        : null;
    // This is the exact remaining duration used by the live-day planner,
    // including learned estimate blending, capacity bias, and logged time.
    // Expose it only when it meaningfully differs from the user's remaining estimate.
    const plannerMins =
      !waiting && task.estimate_mins > 0 && typeof plannedFit?.estimatedRemainingMins === 'number'
        ? Math.max(0, plannedFit.estimatedRemainingMins)
        : null;
    const enteredRemainingMins = Math.max(0, Math.round(remainingForThis));
    // Show every real difference explicitly. A hidden 5m or 15% threshold
    // makes the plan look like it agrees when it does not.
    const learnedPlanMins =
      task.status !== 'done' && plannerMins != null && Math.round(plannerMins) !== enteredRemainingMins
        ? plannerMins
        : null;
    const isLocated = !waiting && isRouteStop(task);
    const locatedIdx = isLocated ? locatedIndexById[task.id] : -1;
    // A conditional act whose linked task is done is no longer waiting. It
    // counts as ordinary work: it takes capacity, a fit cue and a place.
    const dependencyReady = readiness.dependencySatisfied && task.time_role === 'conditional';
    const nextEvidence = nextWork?.evidenceById[task.id] ?? null;
    const nextAfterId = nextWork?.nextAfterTaskIdById[task.id] ?? null;
    const nextAfterLabel = nextAfterId ? taskTitleById.get(nextAfterId) ?? null : null;

    return {
      task,
      index,
      remainingForThis,
      liveLogged,
      overCap,
      sequentialFit,
      dueLabel,
      fitLabel: waiting
        ? 'Waiting for trigger'
        : dependencyReady ? 'Ready' : (plannedFit?.fitLabel ?? null),
      fitReason: waiting
        ? (() => {
            const waitReason = task.time_role === 'conditional' && task.trigger_condition
              ? task.trigger_condition
              : readiness.blockedBy[0];
            return waitReason ? `Waiting for: ${waitReason}` : 'Waiting for its contextual trigger.';
          })()
        : dependencyReady ? 'Ready: the task it waits on is done.' : (plannedFit?.reason ?? null),
      anyActive,
      subs,
      learnedHint,
      learnedPlanMins,
      jobLabel: jobs.find((job) => job.id === task.job_id)?.name ?? null,
      expanded: isDesktop ? openTaskId === task.id : expandedId === task.id,
      isLocated,
      locatedIdx,
      nextEvidence: nextEvidence
        ? {
            ...nextEvidence,
            isNext: nextWork?.nextTaskId === task.id,
            nextAfterLabel,
          }
        : null,
    };
  });
}
