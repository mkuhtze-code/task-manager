// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import TravelInstrument from '@/components/travel/TravelInstrument';
import TravelToolsStrip from '@/components/travel/TravelToolsStrip';
import TripDayPanel from '@/components/TripDayPanel';
import TripStopRow from '@/components/TripStopRow';
import TravelMeetingSequenceRow from '@/components/TravelMeetingSequenceRow';

afterEach(() => cleanup());

describe('R4.2 Travel Instrument visual contract', () => {
  it('renders supplied overview pulse values and one entitled Plan trip primary', () => {
    const onPlanTrip = vi.fn();
    render(<TravelInstrument activeCount={2} upcomingCount={3} pulseMeta="One trip needs attention" attention canCreate onPlanTrip={onPlanTrip} />);
    const instrument = screen.getByTestId('travel-instrument');
    expect(instrument.getAttribute('data-active-count')).toBe('2');
    expect(instrument.querySelector('.page-header__signal')?.textContent).toBe('2');
    expect(instrument.querySelector('.page-header__readout-label')?.textContent).toBe('IN MOTION');
    expect(instrument.querySelector('.page-header__stats')?.textContent).toContain('ALL TRIPS');
    expect(screen.getByText('One trip needs attention')).toBeTruthy();
    fireEvent.click(screen.getByTestId('travel-plan-primary'));
    expect(onPlanTrip).toHaveBeenCalledTimes(1);
  });

  it('omits Plan trip when creation is not entitled', () => {
    render(<TravelInstrument activeCount={0} upcomingCount={1} pulseMeta={null} attention={false} canCreate={false} onPlanTrip={() => {}} />);
    expect(screen.queryByTestId('travel-plan-primary')).toBeNull();
  });

  it('renders supplied day window, Add stop primary and secondary tools', () => {
    const onAddStop = vi.fn();
    const dayAnchor = { arrivalMins: 780, departureMins: null, windowStartMins: 825, windowEndMins: 1020, usableMins: 195, source: 'arrival' as const };
    render(
      <TripDayPanel dayLabel="Tuesday" dateLabel="Oct 20" dayAnchor={dayAnchor} flightScheduled fitLabel="Fits · 45m spare" conflictCount={0} meetingCount={1} meetingDataState="ready" stopCount={3} knownDriveMins={42} unknownLegCount={1} tightCount={1} projectedEndMins={1020} dayEndOverrunMins={0} daySheetOpen={false} onOpenDaySheet={() => {}} onAddStop={onAddStop}
        secondary={<TravelToolsStrip onFindPlace={() => {}} onOpenVault={() => {}} onOpenMap={() => {}} onOpenStay={() => {}} onEditDates={() => {}} datesOpen={false} sortLabel="Fit" onCycleSort={() => {}} onOpenLibrary={() => {}} />}
      />
    );
    expect(screen.getByTestId('travel-trip-day-instrument')).toBeTruthy();
    expect(screen.getByText('Flight · Land 1:00p · planning 1:45p–5:00p · 3h 15m usable')).toBeTruthy();
    expect(screen.getByText('Fits · 45m spare')).toBeTruthy();
    expect(screen.getByText('42m')).toBeTruthy();
    expect(screen.getByText('1', { selector: '.trip-day-plan-glance__item.is-unverified strong' })).toBeTruthy();
    expect(screen.getByText(/1 tight arrival/)).toBeTruthy();
    fireEvent.click(screen.getByTestId('travel-add-stop-primary'));
    expect(onAddStop).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('travel-tools-strip')).toBeTruthy();
  });



  it('renders meetings as first-class items with route evidence in the unified day sequence', () => {
    render(<TravelMeetingSequenceRow id="meeting-1" title="Supplier review" startAt="2026-12-05T10:00:00" startTimeLocal="10:00" durationMins={45} status="tight" slackMins={15} latestDepartureMins={555} />);
    expect(screen.getByTestId('travel-meeting-meeting-1')).toBeTruthy();
    expect(screen.getByText('Meeting')).toBeTruthy();
    expect(screen.getByText('Tight arrival')).toBeTruthy();
    expect(screen.getByText('10:00a–10:45a · 45m')).toBeTruthy();
    expect(screen.getByText('Leave by 9:15a')).toBeTruthy();
    expect(screen.getByText('15m arrival margin')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Supplier review' }).getAttribute('href')).toBe('/meetings/meeting-1');
  });

  it('keeps stop completion, detail, Maps and reorder affordances reachable', () => {
    const onComplete = vi.fn();
    const onOpen = vi.fn();
    const onPointerDown = vi.fn();
    const onPointerMove = vi.fn();
    const onPointerUp = vi.fn();
    render(
      <TripStopRow
        activity={{ id: 'stop-1', text: 'Supplier pickup', activity_type: 'stop', estimate_mins: 30, drive_mins_to_next: 15, location_text: '12 Test Road', lat: -27.4, stop_kind: 'work', presence: 'duration', time_type: 'flexible', fixed_time: null }}
        flightDetailLabel={null} rowStyle={{}} conflict={false} routeUnverifiable={false} tightArrival latestDepartureLabel="9:15a" manualSort workLabel="Job · Site fitout"
        driveGlanceLabel="15m" driveLabel="15m" driveDetail="Drive to next stop" mapsUrl="https://maps.google.com/"
        onComplete={onComplete} onOpen={onOpen} onNearbyDrive={() => {}} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
        fmtMins={(n) => `${n}m`} fmtClock={(t) => t} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Mark complete' }));
    fireEvent.click(screen.getByText('Supplier pickup'));
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Drag to reorder' }));
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onPointerDown).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('link', { name: /Open in Maps/ }).getAttribute('href')).toBe('https://maps.google.com/');
    expect(screen.getByText('Job · Site fitout')).toBeTruthy();
    expect(screen.getByText('tight arrival · leave by 9:15a')).toBeTruthy();
    expect(document.querySelector('.ins-travel-stop-row__main')).toBeTruthy();
  });

  it('does not repeat unknown drive wording on a stop row', () => {
    const { container } = render(
      <TripStopRow
        activity={{ id: 'stop-2', text: 'Depot collection', activity_type: 'stop', estimate_mins: 20, drive_mins_to_next: 0, location_text: 'Bristol depot', lat: -27.4, stop_kind: 'work', presence: 'duration', time_type: 'fixed', fixed_time: '15:00' }}
        flightDetailLabel={null} rowStyle={{}} conflict={false} routeUnverifiable tightArrival={false} manualSort workLabel={null}
        driveGlanceLabel="unknown" driveLabel={null} driveDetail={null} mapsUrl={null}
        onComplete={() => {}} onOpen={() => {}} onNearbyDrive={() => {}} onPointerDown={() => {}} onPointerMove={() => {}} onPointerUp={() => {}}
        fmtMins={(n) => `${n}m`} fmtClock={(t) => t} />
    );
    expect(container.textContent).not.toContain('drive time unverified');
    expect(container.textContent).not.toContain('drive unknown');
  });

  it('wires both travel pages through the shared shell menu', () => {
    const overview = readFileSync(join(process.cwd(), 'app/travel/page.tsx'), 'utf8');
    const tripPage = readFileSync(join(process.cwd(), 'app/travel/[tripId]/page.tsx'), 'utf8');
    const chrome = readFileSync(join(process.cwd(), 'components/AppChrome.tsx'), 'utf8');
    expect(overview).toContain('<TravelInstrument');
    expect(overview).toContain('canCreate={canTravel}');
    expect(overview).not.toContain('GearMenu');
    expect(tripPage).toContain('<TripDayPanel');
    expect(tripPage).toContain('<TravelToolsStrip');
    expect(tripPage).toContain('ins-travel-capture-sheet');
    expect(tripPage).toContain('ins-travel-status');
    expect(tripPage).not.toContain('GearMenu');
    expect(chrome).toContain('<GearMenu');
    expect(chrome).toContain('<SystemDock');
    const emptyState = overview.slice(overview.indexOf('trips.length === 0 ?'), overview.indexOf('totalVisible === 0 ?'));
    expect(emptyState).not.toContain('Plan a trip');
  });
});
