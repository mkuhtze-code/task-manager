import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {describe,expect,it} from 'vitest';
const read=(p:string)=>readFileSync(join(process.cwd(),p),'utf8');
describe('R6 Jobs continuity pulse',()=>{
  const ji=read('components/jobs/JobsInstrument.tsx'),jp=read('app/jobs/page.tsx'),mi=read('components/meetings/MeetingsInstrument.tsx'),mp=read('app/meetings/page.tsx'),css=read('app/instrument-jobs-meetings.css'),chrome=read('components/AppChrome.tsx');
  it('labels the Jobs readout by the state its existing selectors represent',()=>{
    expect(ji).toContain("'ACTIVE TODAY'");
    expect(ji).toContain("'OPEN JOBS'");
    expect(ji).toContain("'NO OPEN WORK'");
    expect(ji).toContain('jobs-pulse-value');
    expect(ji).toContain('p.activeTodayCount');
    expect(ji).toContain('p.openCount');
    expect(ji).toContain('p.spotlightJobName');
    expect(ji).toContain('p.canCreate ?');
    expect(jp).toContain('<JobsInstrument');
    expect(jp).toContain('canCreate={canJobs}');
    expect(jp).toContain("registerDesktopPrimaryAction('New job'");
  });
  it('leaves Meetings behavior and shared settings composition intact',()=>{
    expect(mi).toContain('meetings-record-primary');
    expect(mi).toContain('p.canRecord?');
    expect(mp).toContain('<MeetingsInstrument');
    expect(mp).toContain('canRecord={canMeetings}');
    expect(chrome).toContain('className="instrument-shell__global-tools"');
  });
  it('keeps the readout scoped, responsive, and keyboard-visible',()=>{
    expect(css).toContain('[data-instrument-shell] .ins-jm-instrument__pulse');
    expect(css).toContain('@media(max-width:380px)');
    expect(css).toContain(':focus-visible');
    expect(css).not.toContain('.jobs-shell');
    expect(css).not.toContain('.meetings-shell');
  });
});
