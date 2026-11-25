import {readFileSync} from 'node:fs';import {join} from 'node:path';import {describe,expect,it} from 'vitest';
const read=(p:string)=>readFileSync(join(process.cwd(),p),'utf8');
describe('Surfaces C1 production composition',()=>{
 const chrome=read('components/AppChrome.tsx'),shared=read('components/instrument/SurfaceInstrument.tsx');
 const sources=['components/jobs/JobsInstrument.tsx','components/meetings/MeetingsInstrument.tsx','components/travel/TravelInstrument.tsx'].map(read);
 it('mounts TodayHeader only on Today in desktop AppChrome',()=>{expect(chrome).toMatch(/pathname === '\/' && session\?\.user\?\.id && headerProps/);expect(chrome).toContain('<TodayHeader {...headerProps} />')});
 it('uses one shared production instrument owner across all three pages',()=>{for(const s of sources){expect(s).toContain('@/components/instrument/SurfaceInstrument');expect(s).toContain('<SurfaceInstrument')}expect(shared).toContain('ins-surface-instrument--constructed')});
 it('preserves the existing surface primary verbs and entitlement gates',()=>{expect(sources[0]).toContain('primaryLabel="New job"');expect(sources[0]).toContain('p.canCreate ? p.onCreate : undefined');expect(sources[1]).toContain('primaryLabel="Record"');expect(sources[1]).toContain('p.canRecord ? p.onRecord : undefined');expect(sources[2]).toContain('primaryLabel="Plan trip"');expect(sources[2]).toContain('canCreate ? onPlanTrip : undefined')});
 it('attaches construction styles to the real production roots',()=>{const css=read('app/surfaces.css');for(const s of ['.jobs-shell','.meetings-shell','.travel-shell','.surface-controls--instrument','.ins-surface-state'])expect(css).toContain(s);for(const p of ['app/jobs/page.tsx','app/meetings/page.tsx','app/travel/page.tsx'])expect(read(p)).toContain('data-surface-root=')});
});
