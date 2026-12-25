import type { CSSProperties } from 'react';
import type { TodayCapacityPresentation } from '@/lib/todayCapacityPresentation';

type TodayCapacityGaugeProps = { capacity: TodayCapacityPresentation; progress01?: number | null; hidden?: boolean; className?: string; };

const DIAL_SIZE = 88;
const DIAL_CENTER = DIAL_SIZE / 2;
const DIAL_STROKE = 5.5;
const RING_RADIUS = DIAL_CENTER - 7;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/** Compact, time-first copy for the centre of the dial. */
export function formatTodayCapacityDialLabel(capacity: TodayCapacityPresentation): string {
  if (capacity.state === 'outside') return 'Outside';
  if (capacity.state === 'clear') return 'Day clear';
  const duration = capacity.primary.replace(/^About\s+/, '').replace(/\s+(?:left|short)$/, '').trim();
  const compact = duration.replace(/\s+/g, '');
  if (capacity.state === 'over') return compact.includes('m') && compact.includes('h') ? compact : `${compact} short`;
  if (compact.includes('m') && compact.includes('h')) return compact;
  return `${compact} left`;
}

/** A real capacity face: the arc is drawn only from a finite engine ratio. */
export function TodayCapacityGauge({ capacity, progress01 = null, hidden = false, className = '' }: TodayCapacityGaugeProps) {
  const label = formatTodayCapacityDialLabel(capacity);
  const validProgress = capacity.state !== 'outside' && capacity.state !== 'clear' && typeof progress01 === 'number' && Number.isFinite(progress01) ? Math.max(0, Math.min(progress01, 1)) : null;
  const stateName = capacity.state === 'over' ? 'over capacity' : capacity.state === 'outside' ? 'outside work hours' : capacity.state === 'clear' ? 'day clear' : 'available';
  return (
    <div className={['today-capacity-gauge', 'ins-today-instrument__capacity-readout', className].filter(Boolean).join(' ')} role="img" aria-label={`Capacity: ${stateName}. ${capacity.primary}`} data-capacity-state={capacity.state} data-progress={validProgress == null || validProgress === 0 ? 'idle' : 'active'} data-testid="today-capacity-gauge" hidden={hidden}>
      <svg className="today-capacity-gauge__ring" viewBox={`0 0 ${DIAL_SIZE} ${DIAL_SIZE}`} aria-hidden="true">
        <circle className="today-capacity-gauge__track" cx={DIAL_CENTER} cy={DIAL_CENTER} r={RING_RADIUS} strokeWidth={DIAL_STROKE} />
        {validProgress != null && validProgress > 0 ? <g transform={`rotate(-90 ${DIAL_CENTER} ${DIAL_CENTER})`}>
          <circle className="today-capacity-gauge__progress" cx={DIAL_CENTER} cy={DIAL_CENTER} r={RING_RADIUS} strokeWidth={DIAL_STROKE} strokeDasharray={`${RING_CIRCUMFERENCE} ${RING_CIRCUMFERENCE}`} strokeDashoffset={RING_CIRCUMFERENCE * (1 - validProgress)} style={{ '--motion-ring-circumference': RING_CIRCUMFERENCE, '--motion-ring-offset': RING_CIRCUMFERENCE * (1 - validProgress) } as CSSProperties} />
        </g> : null}
      </svg>
      <span className="today-capacity-gauge__copy" data-capacity-state={capacity.state}><span className="today-capacity-gauge__kicker" aria-hidden="true">{capacity.state === 'over' ? 'OVER' : capacity.state === 'clear' ? 'CLEAR' : capacity.state === 'outside' ? 'HOURS' : 'TIME'}</span><strong>{label}</strong></span>
    </div>
  );
}