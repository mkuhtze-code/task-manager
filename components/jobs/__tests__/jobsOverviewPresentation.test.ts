import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('Jobs overview presentation contract', () => {
  const page = read('app/jobs/page.tsx');
  const instrument = read('components/jobs/JobsInstrument.tsx');
  const surfaces = read('app/surfaces.css');
  const jobsCss = read('app/jobs/jobs.css');

  it('keeps date navigation, filters and search in one Jobs command cluster', () => {
    expect(page).toMatch(/data-surface-controls="jobs"[\s\S]*ExperienceFilterBar[\s\S]*jobs-controls__utility[\s\S]*SurfaceDatePicker[\s\S]*surface-search/);
    expect(surfaces).toContain('.jobs-controls__utility');
    expect(surfaces).toContain('@media (max-width: 699px)');
  });

  it('separates open and completed work when All is selected', () => {
    expect(page).toContain("renderJobGroup('Open work', openJobsInView)");
    expect(page).toContain("renderJobGroup('Completed', completedJobsInView)");
    expect(page).toContain('jobs-stage__meta');
  });

  it('renders jobs through the shared object row, not separate cards', () => {
    expect(page).toContain('<JobRow');
    expect(page).toContain('ins-object-list');
    expect(page).toContain('ins-list-section jobs-stage');
    expect(jobsCss).toContain('.job-row__next');
    expect(page).not.toContain('jobs-card');
  });

  it('routes job cards through Next Link so the configured app basePath is preserved', () => {
    expect(page).toContain("import Link from 'next/link'");
    expect(page).toContain('<Link');
    expect(page).toContain("href={'/jobs/' + job.id}");
    expect(page).not.toMatch(/<a(?:\s|>)/);
  });

  it('does not present loading as a zero-work result', () => {
    expect(instrument).toContain("'READING THE REGISTER'");
    expect(instrument).toContain("'Synchronising job and task records'");
    expect(instrument).toContain("data-loading={p.loading ? 'true' : 'false'}");
  });

  it('uses the established next-task ordering and removes unused history work', () => {
    expect(page).toContain('jobNextTask(tasks, todayStr)');
    expect(page).not.toContain('historyResult');
    expect(page).not.toContain('buildClusters(history)');
  });
});
