/**
 * Mirror the personal speech model's learned rules to the account.
 *
 * Local learning stays the source of truth on the device. These rows make the
 * same evidence readable by server capture (email, agent proposals) so one
 * learned correction applies everywhere.
 *
 * Sync reconciles rather than appends. The stored set must equal the set the
 * device currently applies, so a removed, weakened, retargeted or newly
 * conflicted rule stops applying on server routes. Stale rows are deleted in
 * the same reconciliation pass that writes current rows.
 *
 * Best-effort: if the table is absent, the device is offline, or a write
 * fails, local learning still applies. Nothing here rewrites text.
 */

import { buildLearnedLexicon } from '@/lib/capture/learnedLexicon';
import type { PersonalLanguageModel } from './types';

export type StoredLearnedRule = {
  source_token: string;
  target_token: string;
  origin: 'explicit_correction' | 'name_alias' | 'repeated_usage';
  evidence_count: number;
  /** What the rule corrects. Older rows read as a word rule. */
  kind: 'word' | 'name' | 'job' | 'place' | 'time';
};

export function learnedRulesFromModel(model: PersonalLanguageModel): StoredLearnedRule[] {
  return buildLearnedLexicon({ model }).rules.flatMap((rule) => {
    if (rule.origin === 'accepted_correction') return [];
    return [{
      source_token: rule.spoken,
      target_token: rule.preferred,
      origin: rule.origin,
      evidence_count: rule.evidence,
      kind: rule.kind,
    }];
  });
}

function rulePair(rule: { source_token: string; target_token: string }): string {
  return `${rule.source_token}\u0000${rule.target_token}`;
}

/**
 * Compare stored rows with the device's current rules.
 *
 * Pure and deterministic: the same inputs give the same stale set. A row is
 * stale when the current model no longer produces that exact source→target
 * pair, including when only the target changed.
 */
export function reconcileLearnedRules(
  existing: ReadonlyArray<{ source_token: string; target_token: string }>,
  model: PersonalLanguageModel,
): {
  stale: Array<{ source_token: string; target_token: string }>;
  current: StoredLearnedRule[];
} {
  const current = learnedRulesFromModel(model);
  const keep = new Set(current.map(rulePair));
  const stale = existing
    .filter((row) => !keep.has(rulePair(row)))
    .map((row) => ({ source_token: row.source_token, target_token: row.target_token }));
  return { stale, current };
}

export async function syncSpeechLearnedRules(
  model: PersonalLanguageModel | null | undefined,
): Promise<void> {
  if (!model?.userId || model.userId === 'anon') return;

  try {
    const { supabase } = await import('@/lib/supabaseClient');
    const { data: existing, error: readError } = await supabase
      .from('capture_learned_rules')
      .select('source_token,target_token')
      .eq('user_id', model.userId);
    // A failed read must not delete or write anything.
    if (readError) return;

    const { stale, current } = reconcileLearnedRules(
      (existing ?? []) as Array<{ source_token: string; target_token: string }>,
      model,
    );

    for (const row of stale) {
      const { error } = await supabase
        .from('capture_learned_rules')
        .delete()
        .eq('user_id', model.userId)
        .eq('source_token', row.source_token)
        .eq('target_token', row.target_token);
      // Stop before writing current rows if a delete fails: the next sync
      // retries the same reconciliation.
      if (error) return;
    }

    if (current.length === 0) return;

    const updatedAt = new Date().toISOString();
    const { error } = await supabase
      .from('capture_learned_rules')
      .upsert(
        current.map((rule) => ({ user_id: model.userId, ...rule, updated_at: updatedAt })),
        { onConflict: 'user_id,source_token,target_token' },
      );
    if (error) return;
  } catch {
    // Missing migration, offline, or quota: local learning still applies.
  }
}
