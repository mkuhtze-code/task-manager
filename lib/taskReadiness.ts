/**
 * One readiness rule for tasks across Today, the day read, task lists and MCP.
 *
 * A task is ready only when it is open and not blocked by an unmet dependency
 * or by an unresolved conditional trigger. Dependency readiness is derived on
 * read, so old rows with a dependency and no conditional flag are still blocked.
 */
import type { Task } from './taskTypes';

const DONE_TASK_STATUSES = new Set(['done', 'completed', 'closed']);

export type TaskReadinessTask = {
  id?: string | null;
  status?: string | null;
  text?: string | null;
  time_role?: string | null;
  trigger_condition?: string | null;
  depends_on_task_id?: string | null;
  depends_on_ready?: boolean | null;
};

export type TaskReadinessContext = {
  tasksById?:
    | ReadonlyMap<string, TaskReadinessTask>
    | Record<string, TaskReadinessTask | null | undefined>;
  tasks?: Iterable<TaskReadinessTask>;
};

export type TaskReadiness = {
  ready: boolean;
  blocked: boolean;
  /** Kept as the compatibility meaning of isWaitingForTrigger. */
  waiting: boolean;
  reason: 'done' | 'dependency' | 'conditional' | null;
  dependsOnTaskId: string | null;
  dependencyMet: boolean | null;
  /** True when a linked task is actually done, so a conditional it caused can run. */
  dependencySatisfied: boolean;
  blockingTaskTitle: string | null;
  /** Plain names of what the task waits on, for people and agents. */
  blockedBy: string[];
};

export function isDoneTaskStatus(status: string | null | undefined): boolean {
  return Boolean(status && DONE_TASK_STATUSES.has(String(status).toLowerCase()));
}

export function taskReadinessMap(
  tasks: Iterable<TaskReadinessTask>,
): Map<string, TaskReadinessTask> {
  const map = new Map<string, TaskReadinessTask>();
  for (const task of tasks) {
    if (typeof task.id === 'string' && task.id) map.set(task.id, task);
  }
  return map;
}

function lookupTask(
  id: string,
  context: TaskReadinessContext | undefined,
): TaskReadinessTask | null {
  if (!context) return null;
  const byId = context.tasksById;
  if (byId instanceof Map) return byId.get(id) ?? null;
  if (byId && typeof byId === 'object' && id in byId) {
    return (byId as Record<string, TaskReadinessTask | null | undefined>)[id] ?? null;
  }
  if (context.tasks) {
    for (const task of context.tasks) {
      if (task.id === id) return task;
    }
  }
  return null;
}

export function getTaskReadiness(
  task: TaskReadinessTask | null | undefined,
  context?: TaskReadinessContext,
): TaskReadiness {
  if (!task) {
    return {
      ready: false,
      blocked: false,
      waiting: false,
      reason: 'done',
      dependsOnTaskId: null,
      dependencyMet: null,
      dependencySatisfied: false,
      blockingTaskTitle: null,
      blockedBy: [],
    };
  }

  const done = isDoneTaskStatus(task.status);
  const dependsOnTaskId =
    typeof task.depends_on_task_id === 'string' && task.depends_on_task_id.trim()
      ? task.depends_on_task_id.trim()
      : null;
  const blocker = dependsOnTaskId ? lookupTask(dependsOnTaskId, context) : null;

  let dependencyMet: boolean | null = null;
  if (dependsOnTaskId) {
    if (task.depends_on_ready === true) dependencyMet = true;
    else if (blocker) dependencyMet = isDoneTaskStatus(blocker.status);
    else dependencyMet = false;
  }

  const dependencyBlocked = Boolean(dependsOnTaskId && dependencyMet !== true);
  const isConditional = task.time_role === 'conditional';
  // A conditional task whose linked dependency is done, or whose derived
  // ready flag is already true, is ordinary ready work again.
  const conditionalBlocked =
    isConditional &&
    task.depends_on_ready !== true &&
    !(dependsOnTaskId && dependencyMet === true);
  const blocked = !done && (dependencyBlocked || conditionalBlocked);
  const ready = !done && !blocked;
  const switchingTaskTitle =
    blocker && typeof blocker.text === 'string' && blocker.text.trim()
      ? blocker.text.trim()
      : null;
  const blockingTaskTitle = dependsOnTaskId ? switchingTaskTitle : null;
  const trigger =
    typeof task.trigger_condition === 'string' && task.trigger_condition.trim()
      ? task.trigger_condition.trim()
      : null;

  const blockedBy: string[] = [];
  if (blocked) {
    if (dependencyBlocked) {
      blockedBy.push(blockingTaskTitle ?? trigger ?? 'Missing dependency');
    } else if (conditionalBlocked) {
      blockedBy.push(trigger ?? 'Contextual trigger');
    }
  }

  return {
    ready,
    blocked,
    waiting: blocked,
    reason: done ? 'done' : dependencyBlocked ? 'dependency' : conditionalBlocked ? 'conditional' : null,
    dependsOnTaskId,
    dependencyMet,
    dependencySatisfied: Boolean(dependsOnTaskId && dependencyMet === true),
    blockingTaskTitle,
    blockedBy,
  };
}

export function taskReadinessFields(readiness: TaskReadiness) {
  return {
    ready: readiness.ready,
    blocked: readiness.blocked,
    blockedBy: readiness.blockedBy,
    dependsOnTaskId: readiness.dependsOnTaskId,
    blockingTaskTitle: readiness.blockingTaskTitle,
  };
}

type DependencyFields = {
  depends_on_task_id?: string | null;
  time_role?: Task['time_role'];
  trigger_condition?: string | null;
};

/**
 * Setting a dependency always marks the same write conditional. Removing the
 * last dependency clears the condition it created.
 */
export function normalizeDependencyCondition<T extends DependencyFields>(fields: T): T {
  if (typeof fields.depends_on_task_id === 'string' && fields.depends_on_task_id.trim()) {
    return { ...fields, time_role: 'conditional' as const };
  }
  return fields;
}

export function dependencyWritePatch(input: {
  dependsOnTaskId: string | null;
  triggerCondition?: string | null;
  previous?: Pick<DependencyFields, 'depends_on_task_id' | 'trigger_condition'> | null;
}): DependencyFields {
  const previousHadDependency = Boolean(input.previous?.depends_on_task_id);
  if (input.dependsOnTaskId) {
    return {
      depends_on_task_id: input.dependsOnTaskId,
      time_role: 'conditional',
      ...(input.triggerCondition !== undefined
        ? { trigger_condition: input.triggerCondition }
        : {}),
    };
  }
  if (previousHadDependency) {
    return {
      depends_on_task_id: null,
      time_role: 'act',
      trigger_condition: null,
    };
  }
  return {
    depends_on_task_id: null,
    ...(input.triggerCondition !== undefined
      ? { trigger_condition: input.triggerCondition }
      : {}),
  };
}
