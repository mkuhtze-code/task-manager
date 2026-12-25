'use client';

/**
 * What Dokkit has learned from Capture.
 *
 * Every rule here came from a correction the person accepted. The list is
 * readable and removable: removing a rule stops it applying to the next
 * capture, and the account mirror is reconciled by the existing sync.
 */
import { useEffect, useMemo, useState } from 'react';
import { HoldToConfirm } from '@/lib/ui/motion';
import {
  buildLearnedLexicon,
  type LearnedLexiconKind,
} from '@/lib/capture/learnedLexicon';
import {
  loadLearnedTimePhrases,
  removeTimePhrase,
  saveLearnedTimePhrases,
  type LearnedTimePhrase,
} from '@/lib/capture/learnedTimePhrases';
import { removeNameAlias, removeVocabularyEntry } from '@/lib/capture/learnedAliases';
import { loadSpeechLanguageModel, saveSpeechLanguageModel } from '@/lib/speech/speechModelStore';
import { syncSpeechLearnedRules } from '@/lib/speech/learnedRuleSync';
import { TrashIcon } from '@/components/icons';
import { requestConfirm } from '@/lib/ui/confirm';

const KIND_LABEL: Record<LearnedLexiconKind, string> = {
  word: 'Word',
  name: 'Name',
  job: 'Job',
  place: 'Place',
  time: 'Time',
};

export default function LearnedCapturePanel({ userId }: { userId: string | null }) {
  const [version, setVersion] = useState(0);
  const [status, setStatus] = useState('');
  const [timePhrases, setTimePhrases] = useState<LearnedTimePhrase[]>([]);

  useEffect(() => {
    setTimePhrases(userId ? loadLearnedTimePhrases(userId) : []);
  }, [userId, version]);

  const rules = useMemo(() => {
    if (!userId) return [];
    return buildLearnedLexicon({ model: loadSpeechLanguageModel(userId) }).rules;
  }, [userId, version]);

  async function removeRule(spoken: string, confirmed = false) {
    if (!userId) return;
    if (!confirmed && !(await requestConfirm({ message: `Remove the learned rule for "${spoken}"? Future captures will stop using it.`, title: 'Remove learned rule', confirmLabel: 'Remove rule', cancelLabel: 'Keep rule' }))) return;
    const model = loadSpeechLanguageModel(userId);
    const next = removeVocabularyEntry(removeNameAlias(model, spoken), spoken);
    saveSpeechLanguageModel(next);
    void syncSpeechLearnedRules(next);
    setVersion((value) => value + 1);
    setStatus(`Removed the learned rule for "${spoken}". Future captures will stop using it.`);
  }

  async function removeTime(phrase: string, confirmed = false) {
    if (!userId) return;
    if (!confirmed && !(await requestConfirm({ message: `Remove the learned time "${phrase}"? Future captures will stop using it.`, title: 'Remove learned time', confirmLabel: 'Remove time', cancelLabel: 'Keep it' }))) return;
    const next = removeTimePhrase(timePhrases, phrase);
    setTimePhrases(next);
    saveLearnedTimePhrases(userId, next);
    setStatus(`Removed the learned time "${phrase}". Future captures will stop using it.`);
  }

  const total = rules.length + timePhrases.length;

  return (
    <section className="settings-panel" aria-labelledby="learned-capture-heading">
      <h2 id="learned-capture-heading" className="settings-panel-title">Learned from your corrections</h2>
      <p className="settings-help">
        These rules came from corrections you accepted in Capture. Remove one and
        the next capture stops using it.
      </p>
      {!userId ? (
        <p className="settings-help">Sign in to see your learned words.</p>
      ) : total === 0 ? (
        <p className="settings-help">Nothing learned yet. Fix a word, a name, a job or a time in review and it appears here.</p>
      ) : (
        <ul className="learned-capture-list">
          {rules.map((rule) => (
            <li key={`${rule.kind}:${rule.spoken}`} className="settings-row">
              <span>
                <strong>{rule.spoken}</strong> → {rule.preferred}
                <small> · {KIND_LABEL[rule.kind]}</small>
              </span>
              <HoldToConfirm
                className="btn btn-danger prefs-danger-compact"
                aria-label={`Remove learned rule ${rule.spoken}`}
                title="Hold to remove"
                onClickFallback={() => void removeRule(rule.spoken)}
                onConfirm={() => removeRule(rule.spoken, true)}
              >
                <TrashIcon size={14} /> Remove
              </HoldToConfirm>
            </li>
          ))}
          {timePhrases.map((entry) => (
            <li key={`time:${entry.phrase}`} className="settings-row">
              <span>
                <strong>{entry.phrase}</strong> → {entry.time}
                <small> · {KIND_LABEL.time}</small>
              </span>
              <HoldToConfirm
                className="btn btn-danger prefs-danger-compact"
                aria-label={`Remove learned time ${entry.phrase}`}
                title="Hold to remove"
                onClickFallback={() => void removeTime(entry.phrase)}
                onConfirm={() => removeTime(entry.phrase, true)}
              >
                <TrashIcon size={14} /> Remove
              </HoldToConfirm>
            </li>
          ))}
        </ul>
      )}
      {status ? <p className="settings-status" role="status">{status}</p> : null}
    </section>
  );
}
