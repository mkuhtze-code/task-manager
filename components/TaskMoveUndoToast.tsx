'use client';

import { useRef, useSyncExternalStore } from 'react';
import { useToastPresence } from '@/lib/ui/motion';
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

  const presence = useToastPresence(Boolean(entry));
  const lastRef = useRef({ entry, undoing, error });
  if (entry) lastRef.current = { entry, undoing, error };
  const active = entry ? { entry, undoing, error } : lastRef.current;
  if (!presence.show || !active.entry) return null;
  const activeEntry = active.entry;

  return (
    <div
      className={`task-move-undo motion-toast${presence.closing ? ' is-closing' : ''}`}
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-testid="task-move-undo"
    >
      <p className="task-move-undo__copy">
        Moved <strong className="task-move-undo__title">{activeEntry.title}</strong> to{' '}
        <strong>{activeEntry.destination}</strong>.
        {active.error ? <span className="task-move-undo__note">{active.error}</span> : null}
      </p>
      <button
        type="button"
        className="task-move-undo__button"
        aria-label={`Undo moving ${activeEntry.title} to ${activeEntry.destination}`}
        disabled={active.undoing}
        onClick={() => void undoTaskMove()}
      >
        {active.undoing ? 'Undoing…' : active.error ? 'Try again' : 'Undo'}
      </button>
    </div>
  );
}
