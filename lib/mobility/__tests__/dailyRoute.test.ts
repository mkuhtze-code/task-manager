import { describe, expect, it } from 'vitest';
import { planDailyMobility, type MobilityLeg, type MobilityStop } from '../dailyRoute';
const start: MobilityStop = { id:'home', label:'Home', kind:'home', lat:-36.85, lng:174.76, durationMins:0 };
const job: MobilityStop = { id:'job-a', label:'Project A', kind:'job', lat:-36.86, lng:174.75, durationMins:60 };
const meeting: MobilityStop = { id:'meeting', label:'Client meeting', kind:'meeting', lat:-36.83, lng:174.78, durationMins:45, fixedStartAt:'2026-12-07T10:00:00+13:00', fixedEndAt:'2026-12-07T10:45:00+13:00' };
const leg = (fromId:string,toId:string,durationMins:number):MobilityLeg => ({fromId,toId,durationMins,distanceMeters:durationMins*1000,source:'traffic_aware',calculatedAt:'2026-12-07T07:00:00+13:00'});
describe('daily mobility route planning',()=>{
 it('places flexible project work before a fixed meeting when the route fits',()=>{
  const r=planDailyMobility({dayStartAt:'2026-12-07T08:00:00+13:00',start,stops:[job,meeting],legs:[leg('home','job-a',10),leg('job-a','meeting',15)]});
  expect(r.status).toBe('ready'); expect(r.stops.map(x=>x.stop.id)).toEqual(['job-a','meeting']);
  expect(r.stops[1].arrivalAt).toBe('2026-12-06T20:25:00.000Z'); expect(r.scheduleMutated).toBe(false);
 });
 it('finds a feasible two-stop order instead of committing to the nearest first stop',()=>{
  const a={...job,id:'job-a',label:'Project A',durationMins:10};
  const b={...job,id:'job-b',label:'Project B',durationMins:10};
  const fixed={...meeting,fixedStartAt:'2026-12-07T09:00:00+13:00'};
  const r=planDailyMobility({dayStartAt:'2026-12-07T08:00:00+13:00',start,stops:[a,b,fixed],legs:[
   leg('home','job-a',1),leg('home','job-b',10),leg('job-a','job-b',50),leg('job-b','job-a',1),
   leg('job-a','meeting',1),leg('job-b','meeting',1),leg('home','meeting',30),
  ]});
  expect(r.stops.map((item)=>item.stop.id)).toEqual(['job-b','job-a','meeting']);
  expect(r.status).toBe('ready');
 });
 it('keeps fixed commitments in order and reports late arrival conflicts',()=>{
  const late={...meeting,fixedStartAt:'2026-12-07T08:05:00+13:00'};
  const r=planDailyMobility({dayStartAt:'2026-12-07T08:00:00+13:00',start,stops:[late],legs:[leg('home','meeting',20)]});
  expect(r.status).toBe('conflict'); expect(r.conflicts[0].lateByMins).toBe(15);
 });
 it('never treats missing route evidence as zero minutes',()=>{
  const r=planDailyMobility({dayStartAt:'2026-12-07T08:00:00+13:00',start,stops:[job],legs:[]});
  expect(r.status).toBe('unverifiable'); expect(r.totalDriveMins).toBeNull(); expect(r.unverifiedLegs).toContain('home->job-a');
 });
 it('does not fabricate a dwell duration for a located Job visit',()=>{
  const unknownDuration={...job,durationMins:null};
  const r=planDailyMobility({dayStartAt:'2026-12-07T08:00:00+13:00',start,stops:[unknownDuration],legs:[leg('home','job-a',12)]});
  expect(r.stops).toHaveLength(0);
  expect(r.unverifiedLegs).toContain('unplaced:job-a');
  expect(r.status).toBe('unverifiable');
 });
 it('keeps unlocated stops visible as unlocated',()=>{
  const r=planDailyMobility({dayStartAt:'2026-12-07T08:00:00+13:00',start,stops:[{...job,lat:null,lng:null}],legs:[]});
  expect(r.unlocatedStopIds).toEqual(['job-a']); expect(r.status).toBe('unverifiable');
 });
 it('excludes completed stops without schedule mutation',()=>{
  const r=planDailyMobility({dayStartAt:'2026-12-07T08:00:00+13:00',start,stops:[{...job,completed:true}],legs:[]});
  expect(r.status).toBe('empty'); expect(r.scheduleMutated).toBe(false);
 });
 it('routes flexible-only days when no fixed commitment exists',()=>{
  const b={...job,id:'job-b',label:'Project B'};
  const r=planDailyMobility({dayStartAt:'2026-12-07T08:00:00+13:00',start,stops:[b,job],legs:[leg('home','job-a',5),leg('home','job-b',8),leg('job-a','job-b',7)]});
  expect(r.stops.map(x=>x.stop.id)).toEqual(['job-a','job-b']);
  expect(r.notes).toContain('No return anchor was supplied; drive totals cover the located stops only.');
 });
 it('uses deterministic tie-breaking for equally short insertions',()=>{
  const b={...job,id:'job-b',label:'Project B'};
  const r=planDailyMobility({dayStartAt:'2026-12-07T08:00:00+13:00',start,stops:[b,job],legs:[leg('home','job-a',5),leg('home','job-b',5),leg('job-a','meeting',5),leg('job-b','meeting',5)]});
  expect(r.stops[0].stop.id).toBe('job-a');
 });
 it('respects a user-pinned order even when another order has a shorter drive',()=>{
  const a={...job,id:'job-a',label:'Project A',durationMins:10};
  const b={...job,id:'job-b',label:'Project B',durationMins:10};
  const r=planDailyMobility({dayStartAt:'2026-12-07T08:00:00+13:00',start,stops:[a,b],pinnedOrderIds:['job-b','job-a'],legs:[
   leg('home','job-a',1),leg('home','job-b',20),leg('job-a','job-b',1),leg('job-b','job-a',1),
  ]});
  expect(r.stops.map((item)=>item.stop.id)).toEqual(['job-b','job-a']);
 });

});
