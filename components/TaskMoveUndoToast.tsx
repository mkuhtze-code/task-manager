'use client';

import { useSyncExternalStore } from 'react';
import {
  getServerTaskMoveUndoSnapshot,
  getTaskMoveUndoSnapshot,
  subscribeTaskMoveUndo,
  undoTaskMove,
} from '@/lib/today/taskMoveUndo';

/** Global one-tap Undo bar for immediate single task moves on Today. */
export default function TaskMoveUndoToast() {
  const { entry, undoing, error } = useSyncExternalStore(
    subscribeTaskMoveUndo,
    getTaskMoveUndoSnapshot,
    getServerTaskMoveUndoSnapshot,
  );

  if (!entry) return null;

  return (
    <div
      className="task-move-undo"
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-testid="task-move-undo"
    >
      <p className="task-move-undo__copy">
        Moved <strong className="task-move-undo__title">{entry.title}</strong> to{' '}
        <strong>{entry.destination}</strong>.
        {error ? <span className="task-move-undo__note">{error}</span> : null}
      </p>
      <button
        type="button"
        className="task-move-undo__button"
        aria-label={`Undo moving ${entry.title} to ${entry.destination}`}
        disabled={undoing}
        onClick={() => void undoTaskMove()}
      >
        {undoing ? 'Undoing…' : error ? 'Try again' : 'Undo'}
      </button>
    </div>
  );
}
