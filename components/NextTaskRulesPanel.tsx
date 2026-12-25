'use client';

/**
 * What Dokkit has learned about the owner's work order.
 *
 * Every row is a plain pair rule with its evidence count. The owner can see,
 * reverse or remove it. A conflicting automatic signal never reaches this
 * edit: it keeps the old row and reports the conflict.
 */
import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import { useEffect, useState } from 'react';
import { HoldToConfirm } from '@/lib/ui/motion';
import { supabase } from '@/lib/supabaseClient';
import { fetchNextTaskRules, type NextTaskRule } from '@/lib/nextTaskRules';
import { TrashIcon } from '@/components/icons';
import { requestConfirm } from '@/lib/ui/confirm';

export default function NextTaskRulesPanel({ userId }: { userId: string | null }) {
  const [rules, setRules] = useState<NextTaskRule[]>([]);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'reverse' | 'remove' | null>(null);

  useEffect(() => {
    let active = true;
    if (!userId) {
      setRules([]);
      return;
    }
    setLoading(true);
    setStatus('');
    void fetchNextTaskRules(supabase, userId).then((rows) => {
      if (!active) return;
      setRules(rows);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [userId]);

  async function reverseRule(rule: NextTaskRule) {
    if (!userId || busyId) return;
    setBusyId(rule.id);
    setBusyAction('reverse');
    setStatus('Saving…');
    const { data, error } = await supabase
      .from('next_task_rules')
      .update({
        before_task_id: rule.after_task_id,
        after_task_id: rule.before_task_id,
        before_label: rule.after_label,
        after_label: rule.before_label,
        updated_at: new Date().toISOString(),
      })
      .eq('id', rule.id)
      .eq('user_id', userId)
      .select('id, user_id, before_task_id, after_task_id, before_label, after_label, evidence_count, created_at, updated_at')
      .maybeSingle();
    setBusyId(null);
    setBusyAction(null);
    if (error || !data) {
      setStatus('Could not reverse that order. The earlier rule was kept. Try again.');
      return;
    }
    const saved = data as NextTaskRule;
    setRules((current) => current.map((item) => (item.id === saved.id ? saved : item)));
    setStatus(`Reversed. "${saved.before_label}" now comes before "${saved.after_label}".`);
  }

  async function removeRule(rule: NextTaskRule, confirmed = false) {
    if (!userId || busyId) return;
    if (!confirmed && !(await requestConfirm({ message: `Remove the order rule "${rule.before_label}" before "${rule.after_label}"? Dokkit will stop using it.`, title: 'Remove order rule', confirmLabel: 'Remove rule', cancelLabel: 'Keep rule' }))) return;
    setBusyId(rule.id);
    setBusyAction('remove');
    setStatus('Removing…');
    const { error } = await supabase
      .from('next_task_rules')
      .delete()
      .eq('id', rule.id)
      .eq('user_id', userId);
    setBusyId(null);
    setBusyAction(null);
    if (error) {
      setStatus('Could not remove that rule. It is still in use. Try again.');
      return;
    }
    setRules((current) => current.filter((item) => item.id !== rule.id));
    setStatus('Removed that order rule.');
  }

  return (
    <section className="settings-panel" aria-labelledby="next-task-rules-heading">
      <h2 id="next-task-rules-heading" className="settings-panel-title">Learned work order</h2>
      <p className="settings-help">
        These rules come from “Not this one” and your reorders. They only break
        a tie between tasks in the same timing tier. Reverse or remove one here.
      </p>
      {!userId ? (
        <p className="settings-help">Sign in to see your work-order rules.</p>
      ) : loading ? (
        <InstrumentLoadingState label="Loading your work-order rules" variant="panel" rows={2} />
      ) : rules.length === 0 ? (
        <p className="settings-help">
          Nothing learned yet. Use “Not this one” on Today and it appears here.
        </p>
      ) : (
        <ul className="learned-capture-list" data-testid="next-task-rules-list">
          {rules.map((rule) => (
            <li key={rule.id} className="settings-row">
              <span>
                <strong>{rule.before_label || 'Task'}</strong> before{' '}
                <strong>{rule.after_label || 'Task'}</strong>
                <small>
                  {' '}· {rule.evidence_count} {rule.evidence_count === 1 ? 'time' : 'times'}
                </small>
              </span>
              <span>
                <button
                  type="button"
                  className="btn-text"
                  disabled={busyId === rule.id}
                  aria-label={`Reverse order rule ${rule.before_label} before ${rule.after_label}`}
                  onClick={() => void reverseRule(rule)}
                >
                  {busyId === rule.id && busyAction === 'reverse' ? 'Reversing…' : 'Reverse'}
                </button>{' '}
                <HoldToConfirm
                  className="btn btn-danger prefs-danger-compact"
                  disabled={busyId === rule.id}
                  aria-label={`Remove order rule ${rule.before_label} before ${rule.after_label}`}
                  title="Hold to remove"
                  onClickFallback={() => void removeRule(rule)}
                  onConfirm={() => void removeRule(rule, true)}
                >
                  <TrashIcon size={14} /> {busyId === rule.id && busyAction === 'remove' ? 'Removing…' : 'Remove'}
                </HoldToConfirm>
              </span>
            </li>
          ))}
        </ul>
      )}
      {status ? <p className="settings-status" role={/^Could/.test(status) ? 'alert' : 'status'}>{status}</p> : null}
    </section>
  );
}
