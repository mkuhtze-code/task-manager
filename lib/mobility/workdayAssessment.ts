import type { DailyMobilityPlan } from './dailyRoute';

export type WorkdayMode = 'home_based' | 'office_based';
export type WorkdayModeAssessment = {
  homeBased: { feasible: boolean; driveMins: number | null; status: DailyMobilityPlan['status'] };
  officeBased: { feasible: boolean; driveMins: number | null; status: DailyMobilityPlan['status'] };
  travelDifferenceMins: number | null;
  lowerTravelOption: WorkdayMode | 'equal' | null;
  requiredOnsiteStopIds: string[];
  homeMissingRequiredOnsiteStopIds: string[];
  officeMissingRequiredOnsiteStopIds: string[];
  missingRequiredOnsiteStopIds: string[];
  decision: 'user_review';
  autonomousChoice: null;
};

/** Compare independently planned Home and Office days without choosing for the user. */
export function assessWorkdayModes(input: {
  homePlan: DailyMobilityPlan;
  officePlan: DailyMobilityPlan;
  requiredOnsiteStopIds?: string[];
}): WorkdayModeAssessment {
  const required = [...new Set(input.requiredOnsiteStopIds ?? [])];
  const homeStops = new Set(input.homePlan.stops.map((item) => item.stop.id));
  const officeStops = new Set(input.officePlan.stops.map((item) => item.stop.id));
  const homeMissing = required.filter((id) => !homeStops.has(id));
  const officeMissing = required.filter((id) => !officeStops.has(id));
  const homeFeasible = input.homePlan.status === 'ready' || input.homePlan.status === 'tight';
  const officeFeasible = input.officePlan.status === 'ready' || input.officePlan.status === 'tight';
  const homeDrive = input.homePlan.totalDriveMins;
  const officeDrive = input.officePlan.totalDriveMins;
  const comparable = homeDrive != null && officeDrive != null && homeFeasible && officeFeasible;
  const difference = comparable ? Math.abs(homeDrive - officeDrive) : null;
  return {
    homeBased: { feasible: homeFeasible && homeMissing.length === 0, driveMins: homeDrive, status: input.homePlan.status },
    officeBased: { feasible: officeFeasible && officeMissing.length === 0, driveMins: officeDrive, status: input.officePlan.status },
    travelDifferenceMins: difference,
    lowerTravelOption: !comparable ? null : homeDrive === officeDrive ? 'equal' : homeDrive < officeDrive ? 'home_based' : 'office_based',
    requiredOnsiteStopIds: required,
    homeMissingRequiredOnsiteStopIds: homeMissing,
    officeMissingRequiredOnsiteStopIds: officeMissing,
    missingRequiredOnsiteStopIds: [...new Set([...homeMissing, ...officeMissing])],
    decision: 'user_review',
    autonomousChoice: null,
  };
}
