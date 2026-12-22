import '../../instrument/__tests__/surfaceCompositionC1.test';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {describe,expect,it} from 'vitest';
const read=(p:string)=>readFileSync(join(process.cwd(),p),'utf8');
describe('R3 Jobs and Meetings composition contract',()=>{
  const ji=read('components/jobs/JobsInstrument.tsx'),jp=read('app/jobs/page.tsx'),mi=read('components/meetings/MeetingsInstrument.tsx'),mp=read('app/meetings/page.tsx'),css=read('app/surfaces.css'),chrome=read('components/AppChrome.tsx');
  it('gates New job and preserves Jobs pulse',()=>{
    expect(ji).toContain('jobs-create-primary');
    expect(ji).toContain('p.canCreate ?');
    expect(ji).toContain('activeTodayCount');
    expect(ji).toContain('openCount');
    expect(ji).toContain('unstartedCount');
    expect(ji).toContain('READING THE REGISTER');
    expect(jp).toContain('<JobsInstrument');
    expect(jp).toContain('canCreate={canJobs}');
    expect(jp).toContain("registerDesktopPrimaryAction('New job'");
  });
  it('keeps Add meeting primary and Capture on Today secondary on desktop and preserves Meetings pulse',()=>{
    expect(mi).toContain('meetings-add-primary');
    expect(mi).toContain('Add meeting');
    expect(mi).toContain('meetings-capture-link');
    expect(mi).toContain('Capture on Today');
    expect(mi).toContain('liveCount');
    expect(mi).toContain('todayCount');
    expect(mi).toContain('upcomingCount');
    expect(mi).toContain('flexibleCount');
    expect(mp).toContain('<MeetingsInstrument');
    expect(mp).toContain('canCreate={canMeetings}');
    expect(mp).toContain('onCreate={() => setNewMeetingOpen(true)}');
    expect(mp).toContain('canCapture={isDesktop ? canMeetings : false}');
    expect(mp).toContain('meeting-pulse');
    expect(mp).toContain("registerDesktopPrimaryAction('Add meeting'");
  });
  it('uses one shared settings menu in the shell',()=>{
    expect(chrome).toContain('<GearMenu');
    expect(chrome).toContain('<SystemDock');
    expect(jp).not.toContain('GearMenu');
    expect(mp).not.toContain('GearMenu');
  });
  it('scopes chrome to Instrument shell',()=>{
    expect(css).toContain('.ins-jm-instrument');
    expect(css).toContain('var(--steel)');
    expect(css).toContain('.jobs-shell');
    expect(css).toContain('.meetings-shell');
    expect(css).not.toContain('!important');
    expect(read('app/reset/base.css')).toContain(':focus-visible');
  });
  it('has no duplicate empty-state primary',()=>{
    expect(jp.slice(jp.indexOf('No jobs yet.'),jp.indexOf('Nothing in this list.'))).not.toContain('New job');
    expect(mp.slice(mp.indexOf('No conversations yet'),mp.indexOf('Nothing in this view'))).not.toContain('Record');
  });
});
describe('R6 Jobs continuity pulse',()=>{
  const ji=read('components/jobs/JobsInstrument.tsx'),css=read('app/surfaces.css');
  it('labels each count by the state its existing selectors represent',()=>{
    expect(ji).toContain("'JOBS WITH WORK TODAY'");
    expect(ji).toContain("'OPEN JOBS'");
    expect(ji).toContain("'NO OPEN WORK'");
    expect(ji).toContain('jobs-pulse-value');
    expect(ji).toContain('p.spotlightJobName');
  });
  it('keeps the readout responsive and keyboard-visible',()=>{
    expect(css).toContain('@media (max-width: 767px)');
    expect(read('app/reset/base.css')).toContain(':focus-visible');
  });
});


describe('Jobs tactile motion contract', () => {
  const css = read('app/surfaces.css');
  it('provides deliberate press, hover, focus and progress feedback', () => {
    expect(css).toContain('.jobs-card:active');
    expect(css).toContain('.jobs-card:hover::before');
    expect(css).toContain('.jobs-card__progress-track > span');
    expect(css).toContain('.jobs-shell .jobs-instrument__action:active');
    expect(css).toContain('.job-detail-surface .job-mobile-tab:active');
    expect(css).toContain('outline-offset: 3px');
  });
  it('keeps workspace movement restrained and honours reduced motion', () => {
    expect(css).toContain('@keyframes jobs-surface-arrive');
    expect(css).toContain('@keyframes job-panel-arrive');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('.job-detail-surface .job-workspace-layout > *');
  });
});
