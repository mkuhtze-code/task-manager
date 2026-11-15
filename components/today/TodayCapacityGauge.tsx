import type { TodayCapacityPresentation } from '@/lib/todayCapacityPresentation';

type TodayCapacityGaugeProps = {
  capacity: TodayCapacityPresentation;
  hidden?: boolean;
  className?: string;
};

/**
 * A compact, time-first capacity object. The ring is intentionally a quiet
 * instrument bezel: no progress is drawn unless the engine supplies a real ratio.
 */
export function TodayCapacityGauge({ capacity, hidden = false, className = '' }: TodayCapacityGaugeProps) {
  if (hidden) return null;

  const label = capacity.state === 'outside'
    ? 'Outside hours'
    : capacity.state === 'clear'
      ? 'Clear'
      : capacity.primary.replace(/^About\s+/, '');

  return (
    <div
      className={['today-capacity-gauge', 'ins-today-instrument__capacity-readout', className].filter(Boolean).join(' ')}
      role="img"
      aria-label={`Capacity: ${capacity.primary}`}
      data-capacity-state={capacity.state}
      data-testid="today-capacity-gauge"
    >
      <svg className="today-capacity-gauge__ring" viewBox="0 0 72 72" aria-hidden="true">
        <circle className="today-capacity-gauge__track" cx="36" cy="36" r="31" />
        <circle className="today-capacity-gauge__inner" cx="36" cy="36" r="26" />
      </svg>
      <span className="today-capacity-gauge__copy">
        <span className="today-capacity-gauge__kicker">{capacity.state === 'over' ? 'Over capacity' : 'CAPACITY'}</span>
        <strong>{label}</strong>
      </span>
    </div>
  );
}
