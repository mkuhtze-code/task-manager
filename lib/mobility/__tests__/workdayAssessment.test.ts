import { describe, expect, it } from 'vitest';
import { assessWorkdayModes } from '../workdayAssessment';
import type { DailyMobilityPlan } from '../dailyRoute';
function plan(status: DailyMobilityPlan['status'], drive: number | null, ids: string[]): DailyMobilityPlan {
 return { status, stops: ids.map((id,index)=>({stop:{id,label:id,kind:'job',lat:-36.8,lng:174.7,durationMins:30},sequence:index+1,arrivalAt:null,departureAt:null,driveFromPreviousMins:null,waitBeforeStartMins:0,slackBeforeFixedStartMins:null,evidence:'unknown'})),totalDriveMins:drive,totalDistanceMeters:null,unlocatedStopIds:[],unverifiedLegs:[],conflicts:[],notes:[],routeIsAdvisory:true,scheduleMutated:false };
}
describe('workday mode assessment',()=>{
 it('compares Home and Office travel without making the work-location decision',()=>{
  const result=assessWorkdayModes({homePlan:plan('ready',70,['site-a','meeting']),officePlan:plan('ready',115,['site-a','meeting']),requiredOnsiteStopIds:['site-a']});
  expect(result.homeBased.feasible).toBe(true);
  expect(result.travelDifferenceMins).toBe(45);
  expect(result.lowerTravelOption).toBe('home_based');
  expect(result.decision).toBe('user_review');
  expect(result.autonomousChoice).toBeNull();
 });
 it('does not claim Home is viable when a required on-site commitment is absent',()=>{
  const result=assessWorkdayModes({homePlan:plan('ready',35,['site-b']),officePlan:plan('ready',65,['site-a','site-b']),requiredOnsiteStopIds:['site-a']});
  expect(result.homeBased.feasible).toBe(false);
  expect(result.missingRequiredOnsiteStopIds).toEqual(['site-a']);
 });
 it('withholds comparisons when either route is unverifiable',()=>{
  const result=assessWorkdayModes({homePlan:plan('unverifiable',null,[]),officePlan:plan('ready',65,['site-a'])});
  expect(result.travelDifferenceMins).toBeNull();
  expect(result.lowerTravelOption).toBeNull();
 });
});
