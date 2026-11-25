import type { TodayCapacityPresentation } from '@/lib/todayCapacityPresentation';

type TodayCapacityGaugeProps = {
  capacity: TodayCapacityPresentation;
  progress01?: number | null;
  hidden?: boolean;
  className?: string;
};

const RING_RADIUS = 37;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/** A single-line, time-first label sized for both compact and full dial faces. */
export function formatTodayCapacityDialLabel(capacity: TodayCapacityPresentation): string {
  if (capacity.state === 'outside') return 'Outside';
  if (capacity.state === 'clear') return 'Day clear';

  const duration = capacity.primary
    .replace(/^About\\s+/, '')
    .replace(/\\s+(?:left|short)$/, '')
    .trim();
  // Preserve hour/minute information while dropping prose that competes with
  // the small dial. State is communicated by the face and full accessible name.
  return duration.replace(/\\s+/g, ' ');
}

/** Time-first dial. Only a supplied, finite engine ratio may draw an arc. */
export function TodayCapacityGauge({ capacity, progress01 = null, hidden = false, className = '' }: TodayCapacityGaugeProps) {
  const label = formatTodayCapacityDialLabel(capacity);
  const validProgress = capacity.state !== 'outside' && capacity.state !== 'clear' &&
    typeof progress01 === 'number' && Number.isFinite(progress01)
    ? Math.max(0, Math.min(progress01, 1))
    : null;
  const stateName = capacity.state === 'over'
    ? 'over capacity'
    : capacity.state === 'outside'
      ? 'outside work hours'
      : capacity.state === 'clear'
        ? 'day clear'
        : 'available';

  return (
    <div
      className={['today-capacity-gauge', 'ins-today-instrument__capacity-readout', className].filter(Boolean).join(' ')}
      role="img"
      aria-label={`Capacity: ${stateName}. ${capacity.primary}`}
      data-capacity-state={capacity.state}
      data-progress={validProgress == null || validProgress === 0 ? 'idle' : 'active'}
      data-testid="today-capacity-gauge"
      hidden={hidden}
    >
      <svg className="today-capacity-gauge__ring" viewBox="0 0 88 88" aria-hidden="true">
        <circle className="today-capacity-gauge__track" cx="44" cy="44" r={RING_RADIUS} />
        {validProgress != null && validProgress > 0 ? (
          <circle
            className="today-capacity-gauge__progress"
            cx="44"
            cy="44"
            r={RING_RADIUS}
            strokeDasharray={`${RING_CIRCUMFERENCE} ${RING_CIRCUMFERENCE}`}
            strokeDashoffset={RING_CIRCUMFERENCE * (1 - validProgress)}
          />
        ) : null}
      </svg>
      <span className="today-capacity-gauge__copy">
        <span className="today-capacity-gauge__kicker" aria-hidden="true">
          {capacity.state === 'over' ? 'OVER' : capacity.state === 'outside' ? 'HOURS' : capacity.state === 'clear' ? 'CAPACITY' : 'TIME'}
        </span>
        <strong>{label}</strong>
      </span>
    </div>
  );
}
