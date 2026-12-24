import { describe, expect, it } from 'vitest';
import {
  dependencyWritePatch,
  getTaskReadiness,
  normalizeDependencyCondition,
} from './taskReadiness';

const blocker = {
  id: 'blocker-1',
  text: 'Get roof quote approved',
  status: 'pending',
};

const legacyDependent = {
  id: 'dependent-1',
  text: 'Order roofing iron',
  status: 'pending',
  time_role: 'act',
  trigger_condition: 'when approved',
  depends_on_task_id: 'blocker-1',
};

describe('shared task readiness rule', () => {
  it('treats a task with an unmet dependency as blocked even when the conditional flag is missing', () => {
    const readiness = getTaskReadiness(legacyDependent, {
      tasksById: new Map([[blocker.id, blocker]]),
    });

    expect(readiness).toMatchObject({
      ready: false,
      blocked: true,
      waiting: true,
      reason: 'dependency',
      dependsOnTaskId: 'blocker-1',
      blockingTaskTitle: 'Get roof quote approved',
      blockedBy: ['Get roof quote approved'],
    });
  });

  it('returns a conditional task to ready work once its blocker is done', () => {
    const readiness = getTaskReadiness(
      { ...legacyDependent, time_role: 'conditional' },
      { tasksById: new Map([[blocker.id, { ...blocker, status: 'done' }]]) },
    );

    expect(readiness).toMatchObject({
      ready: true,
      blocked: false,
      waiting: false,
      reason: null,
      dependencySatisfied: true,
      blockedBy: [],
    });
  });

  it('keeps a conditional task with no dependency blocked by its trigger', () => {
    const readiness = getTaskReadiness({
      id: 'constrained',
      status: 'pending',
      time_role: 'conditional',
      trigger_condition: 'when the builder confirms',
      depends_on_task_id: null,
    });

    expect(readiness).toMatchObject({
      ready: false,
      blocked: true,
      reason: 'conditional',
      blockedBy: ['when the builder confirms'],
    });
  });

  it('marks the same write conditional when a dependency is set and clears it when the last one is removed', () => {
    expect(normalizeDependencyCondition({
      depends_on_task_id: 'blocker-1',
      time_role: 'act',
      trigger_condition: 'when approved',
    })).toMatchObject({
      depends_on_task_id: 'blocker-1',
      time_role: 'conditional',
      trigger_condition: 'when approved',
    });

    expect(dependencyWritePatch({
      dependsOnTaskId: null,
      previous: { depends_on_task_id: 'blocker-1', trigger_condition: 'when approved' },
    })).toEqual({
      depends_on_task_id: null,
      time_role: 'act',
      trigger_condition: null,
    });
  });
});
