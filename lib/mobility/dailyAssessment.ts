import { planDailyMobility, type DailyMobilityPlan, type MobilityLeg, type MobilityStop } from './dailyRoute';
import { assessWorkdayModes, type WorkdayModeAssessment } from './workdayAssessment';

export type MobilityDayCandidate = {
  start: MobilityStop;
  returnTo: MobilityStop;
  legs: MobilityLeg[];
};

export type DailyMobilityAssessment = {
  day: string;
  home: DailyMobilityPlan;
  office: DailyMobilityPlan;
  comparison: WorkdayModeAssessment;
  stopIds: string[];
  generatedAt: string;
  authority: 'read_only';
  routeOrderIsAdvisory: true;
  scheduleMutated: false;
};

/**
 * Runs both workday candidates against the exact same canonical commitment set.
 * Callers must supply only confirmed coordinates and provider-backed route legs.
 * Missing route evidence remains unknown inside planDailyMobility.
 */
export function assessDailyMobilityDay(input: {
  day: string;
  dayStartAt: string;
  nowAt?: string;
  stops: MobilityStop[];
  requiredOnsiteStopIds?: string[];
  home: MobilityDayCandidate;
  office: MobilityDayCandidate;
  generatedAt?: string;
}): DailyMobilityAssessment {
  const sharedStops = input.stops.map((stop) => ({ ...stop }));
  const build = (candidate: MobilityDayCandidate): DailyMobilityPlan =>
    planDailyMobility({
      dayStartAt: input.dayStartAt,
      nowAt: input.nowAt,
      start: candidate.start,
      end: candidate.returnTo,
      stops: sharedStops,
      legs: candidate.legs,
    });
  const home = build(input.home);
  const office = build(input.office);
  return {
    day: input.day,
    home,
    office,
    comparison: assessWorkdayModes({ homePlan: home, officePlan: office, requiredOnsiteStopIds: input.requiredOnsiteStopIds }),
    stopIds: sharedStops.filter((stop) => !stop.completed).map((stop) => stop.id),
    generatedAt: input.generatedAt ?? new Date().toISOString(),
    authority: 'read_only',
    routeOrderIsAdvisory: true,
    scheduleMutated: false,
  };
}
