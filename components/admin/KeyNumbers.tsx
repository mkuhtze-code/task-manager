import Link from 'next/link';
import InfoTip from '@/components/InfoTip';
import type { OverviewPayload } from '@/lib/admin/types';

/** Seven console key numbers with a small 14-day trend line. */
export default function KeyNumbers({
  numbers,
}: {
  numbers: NonNullable<OverviewPayload['keyNumbers']>;
}) {
  if (!numbers.length) return null;
  return (
    <div className="adm-key-grid" aria-label="Key numbers">
      {numbers.map((n) => (
        <Link key={n.key} href={n.href} className="adm-key-card" data-key-number={n.key}>
          <span className="adm-key-value">{n.display}</span>
          <span className="adm-key-label">{n.label}</span>
          <Sparkline series={n.series} label={`${n.label} trend, last 14 days`} />
          {n.note && <InfoTip label={`About ${n.label}`}>{n.note}</InfoTip>}
        </Link>
      ))}
    </div>
  );
}

function Sparkline({ series, label }: { series: { date: string; value: number }[]; label: string }) {
  if (!series || series.length === 0) return null;
  const max = Math.max(1, ...series.map((s) => s.value));
  const step = series.length > 1 ? 100 / (series.length - 1) : 100;
  const points = series
    .map((s, i) => `${(i * step).toFixed(2)},${(30 - (s.value / max) * 26).toFixed(2)}`)
    .join(' ');
  const any = series.some((s) => s.value > 0);
  return (
    <svg className="adm-spark" viewBox="0 0 100 32" preserveAspectRatio="none" role="img" aria-label={label}>
      {any ? (
        <polyline className="adm-spark-line" points={points} />
      ) : (
        <line x1="0" y1="30" x2="100" y2="30" stroke="var(--line)" strokeWidth="1.75" vectorEffect="non-scaling-stroke" />
      )}
    </svg>
  );
}
