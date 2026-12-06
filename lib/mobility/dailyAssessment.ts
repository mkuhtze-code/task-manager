import { planDailyMobility, type DailyMobilityPlan, type MobilityLeg, type MobilityStop } from './dailyRoute';
import { assessWorkdayModes, type WorkdayModeAssessment } from './workdayAssessment';

export type MobilityDayCandidate = {
  start: MobilityStop;
  returnTo: MobilityStop;
  legs: MobilityLeg[];
  /** Optional commute leg before the workday starts (Home → Office). */
  commuteToStart?: MobilityLeg | null;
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
  pinnedOrderIds?: string[];
  home: MobilityDayCandidate;
  office: MobilityDayCandidate;
  generatedAt?: string;
}): DailyMobilityAssessment {
  const sharedStops = input.stops.map((stop) => ({ ...stop }));
  const build = (candidate: MobilityDayCandidate, includeCommute = false): DailyMobilityPlan => {
    const plan = planDailyMobility({
      dayStartAt: input.dayStartAt,
      nowAt: input.nowAt,
      start: candidate.start,
      end: candidate.returnTo,
      stops: sharedStops,
      legs: candidate.legs,
      pinnedOrderIds: input.pinnedOrderIds,
    });
    if (!includeCommute) return plan;
    const commute = candidate.commuteToStart;
    if (!commute || !Number.isFinite(commute.durationMins) || commute.durationMins < 0 || commute.durationMins > 1440) {
      return {
        ...plan,
        status: plan.status === 'conflict' ? 'conflict' : 'unverifiable',
        totalDriveMins: null,
        totalDistanceMeters: null,
        unverifiedLegs: [...plan.unverifiedLegs, commute ? commute.fromId + '->' + commute.toId : 'home->office'],
        notes: [...plan.notes, 'The Home-to-Office commute is not verified; Office comparison is incomplete.'],
      };
    }
    return {
      ...plan,
      totalDriveMins: plan.totalDriveMins == null ? null : plan.totalDriveMins + commute.durationMins,
      totalDistanceMeters: plan.totalDistanceMeters == null || commute.distanceMeters == null
        ? null : plan.totalDistanceMeters + commute.distanceMeters,
      notes: [...plan.notes, 'Driving total includes the Home-to-Office commute before work.'],
    };
  };
  const home = build(input.home);
  const office = build(input.office, true);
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
