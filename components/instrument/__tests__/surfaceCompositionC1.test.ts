import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {describe,expect,it} from 'vitest';
const read=(p:string)=>readFileSync(join(process.cwd(),p),'utf8');
describe('Surfaces C1 production composition',()=>{
 const chrome=read('components/AppChrome.tsx'),shared=read('components/instrument/SurfaceInstrument.tsx');
 const jobs=read('components/jobs/JobsInstrument.tsx'),meetings=read('components/meetings/MeetingsInstrument.tsx'),travel=read('components/travel/TravelInstrument.tsx');
 it('mounts TodayHeader only on Today in desktop AppChrome',()=>{
  expect(chrome).toMatch(/pathname === '\/' && session\?\.user\?\.id && headerProps/);
  expect(chrome).toContain('<TodayHeader {...headerProps} />');
 });
 it('keeps Jobs purpose-built while Meetings and Travel share the common instrument owner',()=>{
  expect(jobs).toContain('className="jobs-instrument"');
  expect(jobs).toContain('data-surface-instrument="jobs"');
  expect(jobs).toContain('jobs-instrument__hero');
  expect(jobs).toContain('jobs-instrument__measures');
  for(const s of [meetings,travel]){
   expect(s).toContain('@/components/instrument/SurfaceInstrument');
   expect(s).toContain('<SurfaceInstrument');
  }
  expect(shared).toContain('ins-surface-instrument--constructed');
 });
 it('preserves each surface primary action and its entitlement gate',()=>{
  expect(jobs).toContain('p.canCreate ?');
  expect(jobs).toContain('p.onCreate');
  expect(jobs).toContain('jobs-create-primary');
  // Meetings keeps Record for desktop only; on mobile the app-level capture
  // control is the single create affordance, so the gate must stay explicit.
  expect(meetings).toContain('<SurfaceInstrument');
  expect(meetings).toContain('primaryLabel="Record"');
  expect(meetings).toContain('p.canRecord && p.onRecord ? p.onRecord : undefined');
  expect(travel).toContain('primaryLabel="Plan trip"');
  expect(travel).toContain('canCreate ? onPlanTrip : undefined');
 });
 it('attaches construction styles to the real production roots',()=>{
  const css=read('app/surfaces.css');
  for(const s of ['.jobs-shell','.meetings-shell','.travel-shell','.surface-controls--instrument','.ins-surface-state','.jobs-instrument','.jobs-card-grid'])expect(css).toContain(s);
  for(const p of ['app/jobs/page.tsx','app/meetings/page.tsx','app/travel/page.tsx'])expect(read(p)).toContain('data-surface-root=');
 });
});
