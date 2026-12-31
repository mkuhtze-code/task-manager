import InfoTip from '@/components/InfoTip';

export type MetricCell = {
  label: string;
  value: string;
  note?: string;
};

/** Lightweight metric cards for product/system admin pages. */
export default function SimpleMetricGrid({ cells }: { cells: MetricCell[] }) {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
        gap: 12,
      }}
    >
      {cells.map((c) => (
        <div
          key={c.label}
          className="settings-panel"
          style={{ margin: 0, padding: '12px 14px' }}
        >
          <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginBottom: 4 }}>
            {c.label}
            {c.note && <InfoTip label={`About ${c.label}`}>{c.note}</InfoTip>}
          </div>
          <div style={{ fontSize: 22, fontWeight: 600, color: 'var(--ink)' }}>{c.value}</div>
        </div>
      ))}
    </div>
  );
}
