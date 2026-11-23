'use client';

export type MeetingsInstrumentProps = {
  liveCount: number; todayCount: number; upcomingCount: number; flexibleCount: number;
  pulseMeta: string | null; pulseAttention: boolean; canRecord: boolean; onRecord: () => void;
};

/** Meetings uses the same instrument face as Today, Jobs and Travel. */
export function MeetingsInstrument(p: MeetingsInstrumentProps) {
  const ahead = p.upcomingCount + p.flexibleCount;
  const signal = p.liveCount > 0 ? p.liveCount + ' live' : p.todayCount > 0 ? p.todayCount + ' today' : ahead > 0 ? ahead + ' ahead' : 'Clear';
  return (
    <section className="ins-surface-instrument ins-jm-instrument" aria-label="Meetings instrument" data-testid="meetings-instrument">
      <div className="ins-surface-instrument__identity ins-jm-instrument__identity">
        <div className="ins-surface-instrument__title">
          <p className="ins-surface-instrument__eyebrow">People / Time</p>
          <h1>Meetings</h1>
        </div>
        <div className="ins-surface-instrument__metric" aria-live="polite">
          <strong>{signal}</strong>
          {p.pulseMeta ? <span data-attention={p.pulseAttention ? 'true' : 'false'}>{p.pulseMeta}</span> : null}
        </div>
      </div>
      {p.canRecord ? <div className="ins-surface-instrument__primary"><button type="button" className="btn-steel ins-surface-instrument__action" onClick={p.onRecord} data-testid="meetings-record-primary">＋ Record</button></div> : null}
    </section>
  );
}
