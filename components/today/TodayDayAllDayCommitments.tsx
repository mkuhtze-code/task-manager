'use client';

import type { DayObjectCommitment } from '@/lib/today/dayObject';

export function TodayDayAllDayCommitments({ commitments }: { commitments: DayObjectCommitment[] }) {
  if (commitments.length === 0) return null;

  return (
    <section className="today-day-object__all-day" aria-label="All-day commitments">
      <span className="today-day-object__all-day-label">All day</span>
      <div className="today-day-object__all-day-items">
        {commitments.map((commitment) => commitment.href
          ? <a key={commitment.id} href={commitment.href}>{commitment.title}</a>
          : <strong key={commitment.id}>{commitment.title}</strong>)}
      </div>
    </section>
  );
}
