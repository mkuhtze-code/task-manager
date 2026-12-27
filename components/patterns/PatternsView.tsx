'use client';

import { useState } from 'react';
import type {
  GeneratePatternsResult,
  PatternActionRow,
  PatternCard,
} from '@/lib/patterns/generatePatterns';

export type PatternsViewProps = {
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  result: GeneratePatternsResult;
  busyKey: string | null;
  actionError: string | null;
  onApply: (card: PatternCard) => void;
  onDismiss: (card: PatternCard) => void;
  onUndo: (action: PatternActionRow) => void;
};

export default function PatternsView({
  loading,
  error,
  onRetry,
  result,
  busyKey,
  actionError,
  onApply,
  onDismiss,
  onUndo,
}: PatternsViewProps) {
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const { patterns, archive, waiting } = result;

  if (error) {
    return (
      <button
        type="button"
        className="recalc-error"
        onClick={onRetry}
        disabled={loading}
      >
        {error}
      </button>
    );
  }

  if (loading) {
    return (
      <div className="pk-loading" aria-busy="true">
        <div className="pk-skel tall" />
        <div className="pk-skel" />
        <div className="pk-skel short" />
      </div>
    );
  }

  return (
    <div className="pk-body">
      <p className="pk-intro">
        Only what is strong enough to act on. Each one shows the proof and one
        change Dokkit can make for you.
      </p>

      {actionError ? (
        <p className="pk-action-error" role="alert">
          {actionError}
        </p>
      ) : null}

      {patterns.length === 0 ? (
        <section className="pk-empty" aria-label="No patterns yet">
          <h2 className="pk-empty-title">Nothing strong enough to act on yet.</h2>
          <p className="pk-empty-note">
            Dokkit learns from your finished work: when you add and finish it,
            the day you plan it for, the place or client, your estimates and
            your meetings. It shows a pattern only when the same work repeats
            clearly over different days. Nothing has repeated that clearly yet.
          </p>
          {waiting.length > 0 ? (
            <>
              <p className="pk-empty-sub">Almost there:</p>
              <ul className="pk-waiting">
                {waiting.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </>
          ) : null}
        </section>
      ) : (
        <div className="pk-card-list">
          {patterns.map((card, index) => {
            const busy = busyKey === card.id;
            const confirming = confirmId === card.id;
            return (
              <article
                key={card.id}
                className={card.applied ? 'pk-card is-applied' : 'pk-card'}
                style={{ animationDelay: `${Math.min(index, 4) * 45}ms` }}
              >
                <h2 className="pk-claim">{card.claim}</h2>
                <p className="pk-consequence">{card.consequence}</p>

                <div className="pk-evidence-line">
                  <span className="pk-count">{card.period}</span>
                </div>

                <details className="pk-evidence">
                  <summary>
                    See the {card.count} {card.count === 1 ? 'example' : 'examples'}
                  </summary>
                  <ul className="pk-examples">
                    {card.examples.map((example) => (
                      <li key={example.id}>
                        <span className="pk-example-text">{example.label}</span>
                        <span className="pk-example-meta">
                          {example.dateLabel}
                          {example.meta ? ` · ${example.meta}` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>

                {card.applied ? (
                  <div className="pk-applied">
                    <p className="pk-applied-text">{card.applied.summary}</p>
                    <button
                      type="button"
                      className="pk-btn pk-btn-quiet"
                      disabled={busy}
                      onClick={() => {
                        if (card.applied) onUndo(card.applied.action);
                      }}
                    >
                      {busy ? 'Undoing…' : 'Undo'}
                    </button>
                  </div>
                ) : confirming ? (
                  <div className="pk-confirm">
                    <p className="pk-confirm-preview">{card.action.preview}</p>
                    <div className="pk-actions">
                      <button
                        type="button"
                        className="pk-btn pk-btn-primary"
                        disabled={busy}
                        onClick={() => {
                          onApply(card);
                          setConfirmId(null);
                        }}
                      >
                        {busy ? 'Applying…' : 'Apply change'}
                      </button>
                      <button
                        type="button"
                        className="pk-btn pk-btn-quiet"
                        disabled={busy}
                        onClick={() => setConfirmId(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="pk-actions">
                    <button
                      type="button"
                      className="pk-btn pk-btn-primary"
                      disabled={busy}
                      onClick={() => setConfirmId(card.id)}
                    >
                      {card.action.buttonLabel}
                    </button>
                    <button
                      type="button"
                      className="pk-btn pk-btn-quiet"
                      disabled={busy}
                      onClick={() => onDismiss(card)}
                    >
                      Not true — hide this
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {archive.length > 0 ? (
        <details className="pk-archive">
          <summary>
            Hidden or applied earlier ({archive.length})
          </summary>
          <ul className="pk-archive-list">
            {archive.map((item) => (
              <li key={item.id}>
                <div className="pk-archive-main">
                  <span className="pk-archive-claim">{item.claim}</span>
                  {item.action.kind !== 'dismissed' ? (
                    <span className="pk-archive-meta">{item.action.summary}</span>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="pk-btn pk-btn-quiet"
                  disabled={busyKey === `action:${item.action.id}`}
                  onClick={() => onUndo(item.action)}
                >
                  {item.action.kind === 'dismissed' ? 'Restore' : 'Undo'}
                </button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
