import type { CpuBrainContribution } from '../types';
import type { ReconciledConflict } from './types';

export function detectConflicts(contributions: CpuBrainContribution[]): ReconciledConflict[] {
  const observations = contributions.flatMap((c) => c.observations);
  const conflicts: ReconciledConflict[] = [];

  // Decision observations describe different signal families (outcome,
  // task intent, task action, authority). Comparing their raw values against
  // each other manufactures conflicts: ACT, create_task and mayAct=true are
  // compatible, not contradictory. Only compare like-for-like signals.
  const decisions = observations.filter((o) => o.kind === 'decision');
  const signalGroups = new Map<string, typeof decisions>();
  for (const decision of decisions) {
    const key = decision.value.split('=', 1)[0]?.trim();
    if (!key) continue;
    const group = signalGroups.get(key) ?? [];
    group.push(decision);
    signalGroups.set(key, group);
  }
  for (const [signal, group] of signalGroups) {
    const values = new Set(group.map((item) => item.value));
    if (values.size > 1) {
      conflicts.push({
        kind: 'action',
        severity: 'medium',
        message: `Specialist contributions disagree about ${signal}.`,
        evidence: group.map((item) => item.value),
      });
    }
  }

  const constraints = observations.filter((o) => o.kind === 'constraint');
  if (constraints.some((o) => /cannot|blocked|refus|not allowed/i.test(o.value))) {
    conflicts.push({
      kind: 'context',
      severity: 'medium',
      message: 'A contextual constraint may affect execution.',
      evidence: constraints.map((o) => o.value),
    });
  }

  return conflicts;
}
