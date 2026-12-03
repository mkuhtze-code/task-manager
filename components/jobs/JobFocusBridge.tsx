'use client';

type JobFocusBridgeProps = {
  taskText: string | null;
  context: string | null;
  remainingLabel: string | null;
  isOnToday: boolean;
  onPutOnToday: () => void;
  onAddTask: () => void;
};

export default function JobFocusBridge({
  taskText,
  context,
  remainingLabel,
  isOnToday,
  onPutOnToday,
  onAddTask,
}: JobFocusBridgeProps) {
  return (
    <section className="job-focus-bridge" aria-label="Next action and Today placement" data-testid="job-focus-bridge">
      <div className="job-focus-bridge__copy">
        <span className="job-focus-bridge__eyebrow">NEXT IN THIS JOB</span>
        {taskText ? (
          <>
            <h2>{taskText}</h2>
            <p>
              {context ? context + ' · ' : ''}
              {remainingLabel ? remainingLabel + ' remaining' : 'Time estimate not set'}
              {isOnToday ? ' · Already on Today' : ' · Not on Today'}
            </p>
          </>
        ) : (
          <>
            <h2>Define the next move</h2>
            <p>This job has no open task yet. Add one when you are ready to move the work forward.</p>
          </>
        )}
      </div>
      <div className="job-focus-bridge__action">
        {taskText ? (
          isOnToday ? (
            <span className="job-focus-bridge__state" role="status">
              <span aria-hidden="true" /> On Today
            </span>
          ) : (
            <button type="button" className="btn-steel" onClick={onPutOnToday} data-testid="job-next-task-on-today">
              Put on Today <span aria-hidden="true">→</span>
            </button>
          )
        ) : (
          <button type="button" className="btn-steel" onClick={onAddTask}>
            Add first task <span aria-hidden="true">→</span>
          </button>
        )}
      </div>
    </section>
  );
}
