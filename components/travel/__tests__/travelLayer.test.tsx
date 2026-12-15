// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import TripObjectLink from '@/components/TripObjectLink';
import TripDayPanel from '@/components/TripDayPanel';
import type { DayAnchor } from '@/lib/travel/travelContext';
import type { TripLike } from '@/lib/travel/travelSurface';

afterEach(() => cleanup());

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

const trip = {
  id: 'trip-1',
  name: 'Bristol site week',
  start_date: '2026-03-02',
  end_date: '2026-03-04',
  intent: 'work' as const,
} as TripLike;

const anchor: DayAnchor = {
  windowStartMins: 8 * 60,
  windowEndMins: 18 * 60,
  usableMins: 10 * 60,
  arrivalMins: null,
  departureMins: null,
};

describe('Travel layer contract', () => {
  it('renders a trip as one shared object row', () => {
    const { container } = render(
      <TripObjectLink
        trip={trip}
        pressure="now"
        dateRange="2 Mar – 4 Mar"
        stopCount={3}
        phaseLabel="In motion"
        relativeLine="Day 1 of 3"
        dayCount={3}
      />
    );

    const row = container.querySelector('a.ins-object-row');
    expect(row).toBeTruthy();
    expect(row?.getAttribute('href')).toBe('/travel/trip-1');
    expect(row?.getAttribute('data-experience-object')).toBe('trip');
    expect(row?.getAttribute('data-object-state')).toBe('active');
    expect(row?.getAttribute('data-trip-id')).toBe('trip-1');
    expect(container.querySelector('.trip-row__marker')).toBeTruthy();

    expect(screen.getByText('Bristol site week')).toBeTruthy();
    // The glance is the relative line and the stop count, not the whole range.
    expect(container.querySelector('.ins-object-row__glance')?.textContent).toBe(
      'Day 1 of 3 · 3 stops'
    );
    expect(container.querySelector('.ins-object-row__context')?.textContent).toBe(
      '2 Mar – 4 Mar · 3 days · In motion'
    );
  });

  it('states the day window, fit and evidence in the day instrument', () => {
    const onAddStop = vi.fn();
    const onOpenDaySheet = vi.fn();
    const { container } = render(
      <TripDayPanel
        dayAnchor={anchor}
        dayLabel="Mon"
        dateLabel="2 Mar"
        flightScheduled={false}
        fitLabel="Fits · 7h spare"
        conflictCount={0}
        meetingCount={1}
        meetingDataState="ready"
        stopCount={2}
        knownDriveMins={25}
        unknownLegCount={1}
        tightCount={0}
        projectedEndMins={16 * 60}
        dayEndOverrunMins={null}
        daySheetOpen={false}
        onOpenDaySheet={onOpenDaySheet}
        onAddStop={onAddStop}
      />
    );

    const panel = container.querySelector('[data-testid="travel-trip-day-instrument"]');
    expect(panel).toBeTruthy();
    expect(panel?.getAttribute('aria-label')).toBe('Selected trip day');
    expect(panel?.textContent).toContain('Trip day');
    expect(panel?.textContent).toContain('Day window · 8:00a–6:00p · 10h usable');
    expect(panel?.textContent).toContain('Fits · 7h spare');
    expect(panel?.textContent).toContain('1 meeting');

    const evidence = container.querySelectorAll('.trip-day-plan-glance__item');
    expect(evidence).toHaveLength(4);
    expect(Array.from(evidence).map((node) => node.textContent)).toEqual([
      '3sequence items',
      '25mknown drive',
      '1leg needs travel time',
      '4:00pprojected finish',
    ]);
    expect(panel?.textContent).toContain('Travel time not set yet.');

    fireEvent.click(screen.getByRole('button', { name: /Add stop/ }));
    expect(onAddStop).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /Day details/ }));
    expect(onOpenDaySheet).toHaveBeenCalledTimes(1);
  });

  it('keeps the page title in the detail header over a neutral record panel', () => {
    const detail = read('app/travel/[tripId]/page.tsx');
    expect(detail).toContain('<h1 className="app-title travel-detail-title">{trip.name}</h1>');
    expect(detail).toContain('trip-record-panel ins-detail-identity-panel');
    expect(detail).toContain('aria-label="Trip record"');
    expect(detail).toContain('Edit dates');
  });

  it('keeps the list and detail on the shared list and section grammar', () => {
    const page = read('app/travel/page.tsx');
    const overview = read('app/travel/overview.css');
    const surfaces = read('app/surfaces.css');
    const travel = read('app/travel/travel.css');

    expect(page).toContain('trip-section ins-list-section');
    expect(page).toContain('trip-list-maybach ins-object-list');
    expect(page).not.toContain('trip-row-maybach');

    // Rows are ruled, not boxed; the delete action sits beside the row.
    expect(overview).toMatch(/\.travel-shell \.travel-row \{[^}]*border-bottom: 1px solid/);
    expect(overview).not.toMatch(/\.travel-shell \.ins-object-row \{[^}]*border-radius: 14px/);

    // The day instrument and the sequence are ruled sections, not accent cards.
    expect(surfaces).toMatch(
      /\.travel-detail-surface \.trip-day-panel \{[^}]*border: 0;[\s\S]*?box-shadow: none;/
    );
    expect(surfaces).not.toMatch(
      /\.travel-detail-surface \.trip-day-panel \{[^}]*border-left: 4px solid/
    );
    expect(surfaces).toMatch(
      /\.travel-detail-surface \.ins-detail-section--travel-day \{[^}]*box-shadow: none;/
    );
    expect(travel).toMatch(
      /\.travel-detail-surface \.task-main\.ins-travel-stop-row__main \{[^}]*display: grid;/
    );
  });
});
