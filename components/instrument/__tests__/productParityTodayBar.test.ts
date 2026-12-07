import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('Product parity — Today is the floor', () => {
  const jobs = read('app/jobs/page.tsx');
  const meetings = read('app/meetings/page.tsx');
  const travel = read('app/travel/page.tsx');
  const jobDetail = read('app/jobs/[jobId]/page.tsx');
  const jobWorkPlan = read('components/jobs/JobWorkPlan.tsx');
  const meetingDetail = read('app/meetings/[meetingId]/page.tsx');
  const tripDetail = read('app/travel/[tripId]/page.tsx');
  const chrome = read('components/AppChrome.tsx');
  const dock = read('components/instrument/SystemDock.tsx');
  const surfaces = read('app/surfaces.css');
  const jobSheets = read('components/JobSheets.tsx');
  const meetingSheets = read('components/MeetingSheets.tsx');
  const captureSheet = read('components/CaptureSheet.tsx');
  const realitySheet = read('components/RealityCheckSheet.tsx');
  const travelVault = read('components/TravelVaultSheet.tsx');
  const loadingState = read('components/instrument/InstrumentLoadingState.tsx');
  const jobObservations = read('components/JobObservationsPanel.tsx');
  const jobFiles = read('components/JobFilesPanel.tsx');

  it('Jobs uses its purpose-built card register and an explicit retry state', () => {
    expect(jobs).toContain('jobs-card-grid');
    expect(jobs).toContain('className="jobs-card"');
    expect(jobs).toContain('data-state={done ? \'complete\' : tasks.length === 0 ? \'unstarted\' : \'active\'}');
    expect(jobs).toContain('className="recalc-error ins-surface-state ins-surface-state--error ins-surface-state--retry"');
    expect(jobs).toContain('data-state-action="retry"');
    expect(surfaces).toContain('.jobs-card-grid');
    expect(surfaces).toContain('.jobs-card__progress-track');
  });

  it('Meetings and Travel retain shared object rows and explicit retry states', () => {
    for (const page of [meetings, travel]) {
      expect(page).toContain('ins-object-list');
      expect(page).toContain('ins-surface-state--retry');
      expect(page).toContain('data-state-action="retry"');
    }
  });

  it('date navigation remains available in the desktop register and mobile control cluster', () => {
    for (const page of [meetings, travel]) {
      const controls = page.indexOf('data-surface-controls=');
      expect(controls).toBeGreaterThanOrEqual(0);
      const mobileControls = page.slice(controls);
      expect(mobileControls.indexOf('<SurfaceDatePicker')).toBeGreaterThan(0);
    }
    expect(meetings).toContain('desk-meetings-register__date');
    expect(surfaces).toContain('.surface-controls--instrument > .surface-date-picker-pill');
  });

  it('all lists and details use the shared accessible skeleton owner', () => {
    for (const page of [jobs, meetings, travel, jobDetail, meetingDetail, tripDetail]) {
      expect(page).toContain('InstrumentLoadingState');
    }
    expect(loadingState).toContain('aria-busy="true"');
    expect(loadingState).toContain("variant = 'list'");
    expect(loadingState).toContain("variant === 'list'");
    expect(surfaces).toContain('.ins-loading-row');
    expect(surfaces).toContain('@media (prefers-reduced-motion: reduce)');
  });

  it('Travel list exposes recoverable trip-load failures instead of rendering an empty list', () => {
    expect(travel).toContain('error: tripsError');
    expect(travel).toContain('setLoadError("Trips couldn\'t load — tap to retry")');
    expect(travel).toContain('onClick={() => void loadTrips()}');
  });

  it('Job identity and task body use the shared detail section grammar', () => {
    expect(jobDetail).toContain('job-head ins-detail-identity-panel');
    expect(jobDetail).toContain('<JobWorkPlan');
    expect(jobDetail).toContain('onAddTask={openCapture}');
    expect(jobWorkPlan).toContain('ins-detail-section--tasks');
    expect(jobWorkPlan).toContain('Tasks</h2>');
    expect(jobWorkPlan).toContain('onClick={onAddTask}');
    expect(jobDetail).toContain('InstrumentLoadingState');
    expect(jobDetail).toContain('ins-detail-state--error');
  });

  it('Job evidence sections use the shared loading, empty and recoverable error grammar', () => {
    expect(jobObservations).toContain('ins-detail-section');
    expect(jobObservations).toContain('InstrumentLoadingState');
    expect(jobObservations).toContain('ins-detail-state--error');
    expect(jobObservations).toContain('onClick={() => void load()}');
    expect(jobFiles).toContain('ins-detail-section');
    expect(jobFiles).toContain('ins-detail-section__header');
    expect(jobFiles).toContain('InstrumentLoadingState');
    expect(jobFiles).toContain('ins-detail-empty');
  });

  it('Meeting decisions and actions use the same section and empty-state grammar as attendees and notes', () => {
    expect(meetingDetail).toContain('detail-section ins-detail-section');
    expect(meetingDetail).toContain('detail-section-title-row ins-detail-section__header');
    expect(meetingDetail).toContain('meeting-empty ins-detail-empty');
    expect(meetingDetail).toContain('ins-detail-section--notes');
  });

  it('Trip detail has an explicit day-sequence section and keeps the existing trip-day instrument', () => {
    expect(tripDetail).toContain('Day sequence');
    expect(tripDetail).toContain('ins-detail-section--travel-day');
    expect(tripDetail).toContain("import TripDayPanel from '@/components/TripDayPanel'");
    expect(tripDetail).toContain('ins-detail-state--error');
  });

  it('Travel renders meetings inside the shared deterministic day sequence', () => {
    expect(tripDetail).toContain('TravelMeetingSequenceRow');
    expect(tripDetail).toContain('meetingTravelAssessment.assessment.stops.map');
    expect(tripDetail).toContain('Linked meetings couldn’t load');
    expect(tripDetail).not.toContain('TripDayMeetings');
    expect(read('components/TravelMeetingSequenceRow.tsx')).toContain('latestDepartureMins');
    expect(read('components/TravelMeetingSequenceRow.tsx')).toContain('Route unverified');
  });

  it('TodayHeader remains mounted only for the Today route while peer routes share the dock owner', () => {
    expect(chrome).toContain("pathname === '/'");
    expect(chrome).toContain('<SystemDock');
    expect(dock).toContain('aria-current={isCurrent ? \'page\' : undefined}');
    expect(dock).toContain('aria-selected={isCurrent}');
  });

  it('shared list controls, retry targets and section actions meet the 44px interaction floor', () => {
    expect(surfaces).toContain('.surface-controls--instrument .segmented-btn { min-height: 44px; }');
    expect(surfaces).toContain('.ins-surface-state--retry {');
    expect(surfaces).toContain('.ins-detail-section__meta');
    expect(surfaces).toContain('.travel-detail-surface .trip-day-strip button { min-height: 44px; }');
  });

  it('keeps object, capture and close-out sheets on the accessible shared panel lifecycle', () => {
    for (const sheet of [jobSheets, meetingSheets, captureSheet, realitySheet, travelVault]) {
      expect(sheet).toContain('SheetDismiss');
      expect(sheet).toContain('useDialogA11y');
    }
    expect(surfaces).toContain('.capture-sheet > .task-detail-header:not(.ins-detail-sheet-header)');
    expect(surfaces).toContain('.capture-sheet .ins-nav-dismiss');
  });

  it('retains the five root stylesheet contract', () => {
    const layout = read('app/layout.tsx');
    const imports = layout.split('\n').filter((line) => line.startsWith("import './") && line.endsWith(".css';")).map((line) => line.slice(8, -2));
    expect(imports).toEqual([
      './tokens.css',
      './reset/base.css',
      './shell.css',
      './components.css',
      './surfaces.css',
    ]);
  });
});
