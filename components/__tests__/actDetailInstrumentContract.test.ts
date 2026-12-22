import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('Act C1 shared drill-in chrome', () => {
  const layout = read('app/layout.tsx');
  const components = read('app/components.css');
  const surfaces = read('app/surfaces.css');
  const capture = read('components/CaptureSheet.tsx');
  const task = read('components/TaskDetailSheet.tsx');
  const today = read('components/today/TodayPeriodBoard.tsx');
  const depth = read('components/instrument/DepthSheet.tsx');
  const jobs = read('app/jobs/[jobId]/page.tsx');
  const jobWorkspace = read('lib/jobs/loadJobWorkspace.ts');
  const jobSiteDays = read('components/JobSiteDays.tsx');
  const jobObservations = read('components/JobObservationsPanel.tsx');
  const jobWorkPlan = read('components/jobs/JobWorkPlan.tsx');
  const meetings = read('app/meetings/[meetingId]/page.tsx');

  it('keeps the five-file root CSS foundation', () => {
    const imports = [...layout.matchAll(/import\s+['"]([^'"]+\.css)['"]/g)].map((match) => match[1]);
    expect(imports).toEqual([
      './tokens.css',
      './reset/base.css',
      './shell.css',
      './components.css',
      './surfaces.css',
    ]);
  });

  it('uses one shared sheet layer and respects reduced motion', () => {
    expect(components).toContain('.sheet-overlay,');
    expect(components).toContain('.sheet-backdrop,');
    expect(components).toContain('.ins-depth-backdrop');
    expect(components).toContain('z-index: var(--z-sheet)');
    expect(components).toContain('@media (prefers-reduced-motion: reduce)');
    expect(components).toContain('.ins-depth-sheet');
  });

  it('keeps Capture composition and behaviour while removing the legacy paper skin', () => {
    expect(capture).toContain('sheet-panel act-sheet capture-sheet');
    expect(capture).not.toContain('capture-sheet-paper');
    expect(capture).not.toContain('capture-sheet-product');
    expect(capture).toContain('data-capture-origin={captureOrigin ?');
    expect(today).toContain('data-testid="today-capture-primary"');
    expect(capture).toContain('capture-dock-btn');
    expect(capture).toContain('useDialogA11y');
    expect(capture).toContain('aria-modal="true"');
  });

  it('keeps TaskDetailSheet domain actions and focus ownership on both presentations', () => {
    expect(task).toContain("'sheet-panel'");
    expect(task).toContain("'act-sheet'");
    expect(task).not.toContain('task-detail-sheet-refined');
    expect(task).toContain('useDialogA11y');
    expect(task).toContain('desk-detail-action-pills');
    expect(task).toContain('task-detail-action-pills');
    expect(components).toContain('.task-detail-action-pills .detail-pill-primary');
    expect(components).toContain('.task-detail-action-pills .detail-pill-done');
    expect(components).toContain('.desk-pane-detail');
    expect(components).toContain('.desk-detail-grid');
  });

  it('uses the shared detail grammar for Job and Meeting routes', () => {
    expect(jobs).toContain('job-detail-surface');
    expect(jobs).toContain('className="job-head ins-detail-identity-panel"');
    expect(meetings).toContain('meeting-detail-surface');
    expect(meetings).toContain('commitment-detail');
    expect(meetings).toContain('commitment-main');
    expect(meetings).toContain('buildCommitmentPlan');
    expect(meetings).toContain('<DepthSheet');
    expect(surfaces).toContain('.job-detail-surface .job-head');
    expect(surfaces).toContain('.job-detail-surface .job-mobile-tabs');
    expect(surfaces).toContain('.job-detail-surface .job-group-label');
    expect(jobs).toContain('job-workspace-layout');
    expect(jobs).toContain('job-head__metrics');
    expect(jobs).toContain('job-head-edit');
    expect(jobs).not.toContain('<button className="job-head ins-detail-identity-panel"');
    expect(surfaces).toContain('.job-detail-surface .job-workspace-layout');
    expect(surfaces).toContain('.jobs-card:hover');
    expect(surfaces).toContain('.meeting-detail-surface .detail-section');
  });

  it('loads Job context concurrently and scopes linked records to the owner', () => {
    expect(jobWorkspace).toContain('Promise.all([');
    expect(jobs).toContain('loadSequenceRef.current += 1');
    expect(jobs).toContain('requestId !== loadSequenceRef.current');
    expect(jobs).toContain('setJob(null);');
    expect(jobWorkspace).toContain(".from('tasks').select('*').eq('job_id', jobId).eq('user_id', userId)");
    expect(jobWorkspace).toContain(".from('meetings').select('*').eq('job_id', jobId).eq('user_id', userId)");
    expect(jobWorkspace).toContain(".from('entity_aliases').select('id, user_id, alias, entity_type, entity_id, source, active, created_at, updated_at').eq('user_id', userId)");
    expect(jobWorkspace).toContain("warnings.push(\"Linked meetings couldn't load\")");
    expect(jobWorkspace).toContain("warnings.push(\"Task history couldn't load; duration context may be incomplete\")");
    expect(jobs).toContain(".update({ job_id: null })");
    expect(jobs).toContain(".eq('id', jobId)\n      .eq('user_id', userId)");
  });

  it('keeps the canonical task plan as a dedicated Job workspace section', () => {
    expect(jobs).toContain('<JobWorkPlan');
    expect(jobWorkPlan).toContain('<TaskCard');
    expect(jobWorkPlan).toContain('onComplete={onComplete}');
    expect(jobWorkPlan).toContain('onStart={onStart}');
    expect(jobWorkPlan).toContain('onStop={onStop}');
    expect(jobWorkPlan).toContain('onToggleSubtaskDone={onToggleSubtaskDone}');
    expect(jobWorkPlan).toContain('onSaveInfo={onSaveInfo}');
    expect(jobWorkPlan).toContain('isDesktop ? openTaskId === task.id : expandedId === task.id');
  });

  it('does not collapse Job supporting-data failures into successful empty states', () => {
    expect(jobs).toContain('loadWarnings.length > 0');
    expect(jobs).toContain('<JobSupportNotice');
    expect(jobWorkspace).toContain("warnings.push(\"Linked meetings couldn't load\")");
    expect(jobWorkspace).toContain("warnings.push(\"Some task subtasks couldn't load\")");
    expect(jobSiteDays).toContain('if (activityError)');
    expect(jobSiteDays).toContain('if (daysError)');
    expect(jobSiteDays).toContain('if (tripsError)');
    expect(jobSiteDays).toContain('onClick={() => void load()}');
    expect(jobObservations).toContain('if (mediaError)');
    expect(jobObservations).toContain('requestId !== requestRef.current');
  });

  it('keeps DepthSheet on the shared paper/ink/steel tokens', () => {
    expect(depth).toContain('ins-depth-backdrop');
    expect(depth).toContain('ins-depth-sheet');
    expect(components).toContain('background: var(--paper)');
    expect(components).toContain('color: var(--ink)');
    expect(components).toContain('border-color: var(--steel)');
  });
});
