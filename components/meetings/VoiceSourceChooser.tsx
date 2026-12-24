'use client';

import { useState } from 'react';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import type { VoiceSource } from '@/lib/meetings/voiceSource';

/**
 * Dokkit's own voice-source chooser for a meeting note.
 * Shows the services detected on this device plus Standard Android, and asks
 * "Just once" or "Always" before any recording starts.
 */
export default function VoiceSourceChooser({
  options,
  selectedId,
  onChoose,
  onCancel,
}: {
  options: VoiceSource[];
  selectedId: string;
  onChoose: (sourceId: string, remember: boolean) => void;
  onCancel: () => void;
}) {
  const dialogRef = useDialogA11y<HTMLDivElement>(onCancel);
  const [selected, setSelected] = useState(selectedId);

  return (
    <div className="voice-source-backdrop" onClick={onCancel}>
      <div
        ref={dialogRef}
        className="voice-source-chooser"
        role="dialog"
        aria-modal="true"
        aria-labelledby="voice-source-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="voice-source-chooser__head">
          <div>
            <span className="commitment-kicker">Voice input</span>
            <h2 id="voice-source-title">Choose a voice source</h2>
          </div>
          <button type="button" className="meeting-pill meeting-pill--quiet" onClick={onCancel}>
            Cancel
          </button>
        </header>
        <p className="voice-source-chooser__hint">
          Found on this device only. Nothing was sent off your phone.
        </p>
        <div className="voice-source-list" role="radiogroup" aria-label="Voice sources">
          {options.map((option) => {
            const isSelected = selected === option.id;
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                className={
                  isSelected
                    ? 'voice-source-option voice-source-option--selected'
                    : 'voice-source-option'
                }
                onClick={() => setSelected(option.id)}
              >
                <span className="voice-source-option__radio" aria-hidden="true" />
                <span className="voice-source-option__copy">
                  <strong>{option.label}</strong>
                  {option.hint ? <small>{option.hint}</small> : null}
                </span>
              </button>
            );
          })}
        </div>
        <div className="voice-source-chooser__actions">
          <button
            type="button"
            className="meeting-pill meeting-pill--primary"
            onClick={() => onChoose(selected, false)}
          >
            Just once
          </button>
          <button
            type="button"
            className="meeting-pill"
            onClick={() => onChoose(selected, true)}
          >
            Always
          </button>
        </div>
        <p className="voice-source-chooser__footnote">
          Always remembers this choice on this device. Change it any time from the voice source
          line in a meeting note.
        </p>
      </div>
    </div>
  );
}
