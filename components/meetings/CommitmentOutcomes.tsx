'use client';

import { useMemo } from 'react';
import type {
  MeetingAction,
  MeetingDecision,
  MeetingMedia,
  MeetingObservation,
} from '@/lib/meetingTypes';
import type {
  CommitmentAction,
  CommitmentPanel,
  CommitmentPlan,
} from '@/lib/meetings/commitmentDetail';
import CommitmentActionButton from '@/components/meetings/CommitmentActionButton';

type PreviewItem = {
  id: string;
  label: string;
  text: string;
  meta?: string;
  panel: CommitmentPanel;
};

function obsText(obs: MeetingObservation, media: MeetingMedia[]): string {
  const text = obs.text.trim();
  if (text) return text;
  const own = media.filter((item) => item.observation_id === obs.id);
  const photos = own.filter((item) => item.media_type === 'photo').length;
  const voices = own.filter((item) => item.media_type === 'audio').length;
  const parts = [
    photos ? `${photos} photo${photos === 1 ? '' : 's'}` : '',
    voices ? `${voices} voice note${voices === 1 ? '' : 's'}` : '',
  ].filter(Boolean);
  return parts.join(' · ') || 'Captured note';
}

/** A short read of what this commitment has produced, capped at two rows. */
export default function CommitmentOutcomes({
  plan,
  observations,
  decisions,
  actions,
  media,
  onAction,
  onOpenPanel,
}: {
  plan: CommitmentPlan;
  observations: MeetingObservation[];
  decisions: MeetingDecision[];
  actions: MeetingAction[];
  media: MeetingMedia[];
  onAction: (action: CommitmentAction) => void;
  onOpenPanel: (panel: CommitmentPanel) => void;
}) {
  const { items, openActionCount } = useMemo(() => {
    const sortedObs = [...observations].sort((a, b) =>
      String(b.created_at || b.captured_at).localeCompare(String(a.created_at || a.captured_at)),
    );
    const sortedDecisions = [...decisions].sort((a, b) => b.created_at.localeCompare(a.created_at));
    const sortedActions = [...actions].sort((a, b) => b.created_at.localeCompare(a.created_at));
    const openActions = sortedActions.filter((action) => !action.task_id);

    const noteLabel = plan.kind === 'call' ? 'What was said'
      : plan.kind === 'inspection' ? 'Finding'
        : plan.kind === 'event' ? 'Note or photo'
          : plan.kind === 'appointment' ? 'Photo or note'
            : 'Note';
    const items: PreviewItem[] = [];

    const addObs = () => {
      const first = sortedObs[0];
      if (!first) return;
      items.push({
        id: `obs-${first.id}`,
        label: noteLabel,
        text: obsText(first, media),
        meta: first.captured_at ? 'Latest' : undefined,
        panel: 'record',
      });
    };

    if (plan.leadWith === 'decisions') {
      for (const action of openActions.slice(0, 2)) {
        items.push({
          id: `action-${action.id}`,
          label: 'Open action',
          text: action.text,
          meta: 'Not yet in tasks',
          panel: 'outcomes',
        });
      }
      if (items.length < 2) {
        for (const decision of sortedDecisions.slice(0, 2 - items.length)) {
          items.push({
            id: `decision-${decision.id}`,
            label: 'Decision',
            text: decision.text,
            panel: 'outcomes',
          });
        }
      }
      if (items.length === 0 && sortedActions[0]) {
        const placed = sortedActions[0];
        items.push({
          id: `action-${placed.id}`,
          label: 'Action',
          text: placed.text,
          meta: 'In tasks',
          panel: 'outcomes',
        });
      }
      if (items.length === 0) addObs();
    } else {
      addObs();
      if (items.length < 2 && openActions[0]) {
        items.push({
          id: `action-${openActions[0].id}`,
          label: 'Open action',
          text: openActions[0].text,
          meta: 'Not yet in tasks',
          panel: 'outcomes',
        });
      }
      if (items.length < 2 && sortedDecisions[0]) {
        items.push({
          id: `decision-${sortedDecisions[0].id}`,
          label: 'Decision',
          text: sortedDecisions[0].text,
          panel: 'outcomes',
        });
      }
    }

    return { items: items.slice(0, 2), openActionCount: openActions.length };
  }, [actions, decisions, media, observations, plan.kind, plan.leadWith]);

  const captureAction: CommitmentAction = { kind: 'capture', label: plan.captureLabel };

  return (
    <section id="commitment-outcomes" className="commitment-block commitment-outcomes" data-walkthrough="meeting-followups" aria-labelledby="commitment-outcomes-title">
      <header className="commitment-section-head commitment-section-head--row">
        <div className="commitment-section-head__copy">
          <span className="commitment-kicker">{plan.outcomeKicker}</span>
          <h2 id="commitment-outcomes-title">Outcome preview</h2>
        </div>
        {openActionCount > 0 ? (
          <button
            type="button"
            className="commitment-inline-btn"
            onClick={() => onOpenPanel('outcomes')}
          >
            {openActionCount} open action{openActionCount === 1 ? '' : 's'}
          </button>
        ) : null}
      </header>

      {items.length === 0 ? (
        <div className="commitment-outcome-empty">
          <p>Nothing recorded yet.</p>
          <CommitmentActionButton action={captureAction} variant="primary" onAction={onAction} />
        </div>
      ) : (
        <>
          <ul className="commitment-outcome-list">
            {items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="commitment-outcome-row"
                  onClick={() => onOpenPanel(item.panel)}
                >
                  <span className="commitment-outcome-row__label">{item.label}</span>
                  <span className="commitment-outcome-row__text">{item.text}</span>
                  {item.meta ? <span className="commitment-outcome-row__meta">{item.meta}</span> : null}
                </button>
              </li>
            ))}
          </ul>
          <div className="commitment-outcome-actions">
            <CommitmentActionButton action={captureAction} variant="quiet" onAction={onAction} />
            <button type="button" className="commitment-inline-btn" onClick={() => onOpenPanel('outcomes')}>
              View all outcomes
            </button>
          </div>
        </>
      )}
    </section>
  );
}
