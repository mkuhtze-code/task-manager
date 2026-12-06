import { describe, expect, it } from 'vitest';
import { assessDailyMobilityDay } from '../dailyAssessment';
import type { MobilityLeg, MobilityStop } from '../dailyRoute';

const home: MobilityStop = { id: 'home', label: 'Home', kind: 'home', lat: -36.85, lng: 174.76, durationMins: 0 };
const office: MobilityStop = { id: 'office', label: 'Office', kind: 'office', lat: -36.9, lng: 174.8, durationMins: 0 };
const site: MobilityStop = { id: 'site-1', label: 'Project site', kind: 'job', lat: -36.86, lng: 174.75, durationMins: 45 };
const meeting: MobilityStop = { id: 'meeting-1', label: 'Client appointment', kind: 'meeting', lat: -36.83, lng: 174.78, durationMins: 30, fixedStartAt: '2026-12-07T10:00:00+13:00', fixedEndAt: '2026-12-07T10:30:00+13:00' };
const leg = (fromId: string, toId: string, durationMins: number): MobilityLeg => ({
  fromId, toId, durationMins, distanceMeters: durationMins * 1000, source: 'traffic_aware', calculatedAt: '2026-12-07T07:00:00+13:00',
});
const homeLegs = [leg('home','site-1',10), leg('site-1','meeting-1',15), leg('meeting-1','home-return',20), leg('home','meeting-1',20)];
const officeLegs = [leg('office','site-1',20), leg('site-1','meeting-1',25), leg('meeting-1','home-return',25)];
const homeToOffice = leg('home','office',40);

describe('daily mobility assessment orchestration', () => {
  it('compares Home and Office using the same real commitment IDs', () => {
    const result = assessDailyMobilityDay({
      day: '2026-12-07', dayStartAt: '2026-12-07T08:00:00+13:00',
      stops: [site, meeting], requiredOnsiteStopIds: ['site-1'],
      home: { start: home, returnTo: { ...home, id: 'home-return' }, legs: homeLegs },
      office: { start: office, returnTo: { ...home, id: 'home-return' }, legs: officeLegs, commuteToStart: { ...homeToOffice, fromId: 'home', toId: 'office' } },
      generatedAt: '2026-12-07T07:00:00+13:00',
    });
    expect(result.home.stops.map((item) => item.stop.id)).toEqual(['site-1','meeting-1','home-return']);
    expect(result.office.stops.map((item) => item.stop.id)).toEqual(['site-1','meeting-1','home-return']);
    expect(result.office.totalDriveMins).toBe(110);
    expect(result.comparison.travelDifferenceMins).toBe(65);
    expect(result.comparison.decision).toBe('user_review');
    expect(result.comparison.autonomousChoice).toBeNull();
    expect(result.stopIds).toEqual(['site-1','meeting-1']);
    expect(result.scheduleMutated).toBe(false);
  });

  it('keeps missing route legs unknown in both candidates', () => {
    const result = assessDailyMobilityDay({
      day: '2026-12-07', dayStartAt: '2026-12-07T08:00:00+13:00', stops: [site, meeting],
      home: { start: home, returnTo: { ...home, id: 'home-return' }, legs: [] },
      office: { start: office, returnTo: { ...home, id: 'home-return' }, legs: [], commuteToStart: null },
    });
    expect(result.home.status).toBe('unverifiable');
    expect(result.office.status).toBe('unverifiable');
    expect(result.comparison.travelDifferenceMins).toBeNull();
    expect(result.home.totalDriveMins).toBeNull();
  });

  it('assesses the configured Home route when Office is not configured', () => {
    const result = assessDailyMobilityDay({
      day: '2026-12-07', dayStartAt: '2026-12-07T08:00:00+13:00', stops: [site, meeting],
      home: { start: home, returnTo: { ...home, id: 'home-return' }, legs: homeLegs },
      office: null,
    });
    expect(result.home).not.toBeNull();
    expect(result.home?.status).toBe('ready');
    expect(result.office).toBeNull();
    expect(result.comparison).toBeNull();
    expect(result.scheduleMutated).toBe(false);
  });

  it('assesses the configured Home route when Office is not configured', () => {
    const result = assessDailyMobilityDay({
      day: '2026-12-07', dayStartAt: '2026-12-07T08:00:00+13:00', stops: [site, meeting],
      home: { start: home, returnTo: { ...home, id: 'home-return' }, legs: homeLegs },
      office: null,
    });
    expect(result.home).not.toBeNull();
    expect(result.office).toBeNull();
  });

  it('does not mutate the supplied commitments', () => {
    const stops = [site, meeting];
    const before = JSON.stringify(stops);
    assessDailyMobilityDay({
      day: '2026-12-07', dayStartAt: '2026-12-07T08:00:00+13:00', stops,
      home: { start: home, returnTo: { ...home, id: 'home-return' }, legs: homeLegs },
      office: { start: office, returnTo: { ...home, id: 'home-return' }, legs: officeLegs, commuteToStart: homeToOffice },
    });
    expect(JSON.stringify(stops)).toBe(before);
  });
});
