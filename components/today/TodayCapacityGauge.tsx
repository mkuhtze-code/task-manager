import type { TodayCapacityPresentation } from '@/lib/todayCapacityPresentation';

type TodayCapacityGaugeProps = {
  capacity: TodayCapacityPresentation;
  progress01?: number | null;
  hidden?: boolean;
  className?: string;
};

const RING_RADIUS = 31;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/** Time-first dial. The arc is shown only when the engine supplies a valid ratio. */
export function TodayCapacityGauge({ capacity, progress01 = null, hidden = false, className = '' }: TodayCapacityGaugeProps) {
  // Keep every visible state label short enough for the 76px dial; the full
  // state and value remain available through the state-aware accessible label.
  const label = capacity.state === 'outside'
    ? 'Outside'
    : capacity.state === 'clear'
      ? 'Day clear'
      : capacity.primary.replace(/^About\s+/, '');
  const validProgress = capacity.state !== 'outside' && capacity.state !== 'clear' && typeof progress01 === 'number' && Number.isFinite(progress01)
    ? Math.max(0, Math.min(progress01, 1))
    : null;

  return (
    <div
      className={['today-capacity-gauge', 'ins-today-instrument__capacity-readout', className].filter(Boolean).join(' ')}
      role="img"
      aria-label={`Capacity: ${capacity.state === 'over' ? 'over capacity' : capacity.state === 'outside' ? 'outside work hours' : capacity.state === 'clear' ? 'day clear' : 'available'}. ${capacity.primary}`}
      data-capacity-state={capacity.state}
      data-progress={validProgress == null || validProgress === 0 ? 'idle' : 'available'}
      data-testid="today-capacity-gauge"
      hidden={hidden}
    >
      <svg className="today-capacity-gauge__ring" viewBox="0 0 72 72" aria-hidden="true">
        <circle className="today-capacity-gauge__track" cx="36" cy="36" r={RING_RADIUS} />
        {validProgress != null && validProgress > 0 ? (
          <circle
            className="today-capacity-gauge__progress"
            cx="36"
            cy="36"
            r={RING_RADIUS}
            strokeDasharray={`${RING_CIRCUMFERENCE} ${RING_CIRCUMFERENCE}`}
            strokeDashoffset={RING_CIRCUMFERENCE * (1 - validProgress)}
          />
        ) : null}
      </svg>
      <span className="today-capacity-gauge__copy">
        <span className="today-capacity-gauge__kicker">{capacity.state === 'over' ? 'Over capacity' : capacity.state === 'outside' ? 'HOURS' : capacity.state === 'clear' ? 'CAPACITY' : 'LEFT'}</span>
        <strong>{label}</strong>
      </span>
    </div>
  );
}
