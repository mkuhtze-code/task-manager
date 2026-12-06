import { describe, expect, it } from 'vitest';
import { buildGoogleRouteMatrixPayload, normalizeGoogleRouteMatrix, validateMobilityLocations } from '../routeMatrix';
describe('mobility route matrix',()=>{
 it('validates unique coordinates and bounds',()=>{
  expect(validateMobilityLocations([{id:'a',lat:-36.8,lng:174.7},{id:'b',lat:-36.9,lng:174.8}])).toHaveLength(2);
  expect(()=>validateMobilityLocations([{id:'a',lat:91,lng:0},{id:'b',lat:0,lng:0}])).toThrow();
  expect(()=>validateMobilityLocations([{id:'a',lat:0,lng:0},{id:'a',lat:1,lng:1}])).toThrow();
  expect(()=>validateMobilityLocations(Array.from({length:11},(_,i)=>({id:String(i),lat:0,lng:i})))).toThrow('between 2 and 10');
 });
 it('requests traffic-aware driving estimates at the supplied departure time',()=>{
  const locations=validateMobilityLocations([{id:'home',lat:-36.8,lng:174.7},{id:'job',lat:-36.9,lng:174.8}]);
  const payload=buildGoogleRouteMatrixPayload(locations,'2026-12-07T08:00:00+13:00');
  expect(payload.routingPreference).toBe('TRAFFIC_AWARE_OPTIMAL');
  expect(payload.departureTime).toBe('2026-12-07T08:00:00+13:00');
 });
 it('keeps traffic-aware duration, baseline duration and distance distinct',()=>{
  const locations=validateMobilityLocations([{id:'home',lat:-36.8,lng:174.7},{id:'job',lat:-36.9,lng:174.8}]);
  const result=normalizeGoogleRouteMatrix([
   {originIndex:0,destinationIndex:1,condition:'ROUTE_EXISTS',duration:'900s',staticDuration:'600s',distanceMeters:12000},
   {originIndex:1,destinationIndex:0,condition:'ROUTE_NOT_FOUND'}
  ],locations,'2026-12-07T07:00:00Z','2026-12-07T08:00:00+13:00');
  expect(result[0]).toMatchObject({fromId:'home',toId:'job',durationMins:15,staticDurationMins:10,distanceMeters:12000,status:'ok',evidence:{status:'available',source:'traffic_aware',provider:'google_route_matrix',departureAt:'2026-12-07T08:00:00+13:00'}});
  expect(result[1]).toMatchObject({fromId:'job',toId:'home',durationMins:null,status:'no_route'});
 });
});
