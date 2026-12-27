'use client';

import { useState } from 'react';
import type {
  GeneratePatternsResult,
  PatternActionRow,
  PatternCard,
} from '@/lib/patterns/generatePatterns';

export type PatternsViewProps = {
  result: GeneratePatternsResult;
  busyKey: string | null;
  actionError: string | null;
  onApply: (card: PatternCard) => void;
  onDismiss: (card: PatternCard) => void;
  onUndo: (action: PatternActionRow) => void;
};

/**
 * Lessons — the optional, secondary section under the analytics.
 * It keeps the real actions and undo, but never asks a quiz question and
 * never shows near-miss hints.
 */
export default function PatternsView({
  result,
  busyKey,
  actionError,
  onApply,
  onDismiss,
  onUndo,
}: PatternsViewProps) {
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const { patterns, archive } = result;

  return (
    <section className="ls-section" aria-label="Lessons">
      <div className="ls-head">
        <h2 className="ls-title">Lessons</h2>
        <p className="ls-sub">
          Optional changes from work that repeats clearly. Apply one, or come back later.
        </p>
      </div>

      {actionError ? (
        <p className="pk-action-error" role="alert">
          {actionError}
        </p>
      ) : null}

      {patterns.length === 0 ? (
        <p className="ls-empty">No repeating lessons right now. The analytics above still show your work.</p>
      ) : (
        <div className="pk-card-list ls-card-list">
          {patterns.map((card, index) => {
            const busy = busyKey === card.id;
            const confirming = confirmId === card.id;
            return (
              <article
                key={card.id}
                className={card.applied ? 'pk-card is-applied' : 'pk-card'}
                style={{ animationDelay: `${Math.min(index, 4) * 45}ms` }}
              >
                <h3 className="pk-claim">{card.claim}</h3>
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
    </section>
  );
}
