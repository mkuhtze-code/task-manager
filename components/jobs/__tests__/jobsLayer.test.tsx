// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import JobRow from '@/components/jobs/JobRow';

afterEach(() => cleanup());

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('Jobs layer contract', () => {
  it('renders one job as the shared object row with state, place and next work', () => {
    const { container } = render(
      <JobRow
        id="job-holloway"
        name="Holloway extension"
        client="Holloway"
        location="14 Elm Lane, Keynsham"
        state="active"
        glance="2 today"
        next="Call plumber about the leak at 14 Elm"
        scheduled="4 Mar"
        ariaLabel="Holloway extension, In progress, 3 open tasks"
      />
    );

    const row = container.querySelector('a.ins-object-row');
    expect(row).toBeTruthy();
    expect(row?.getAttribute('href')).toBe('/jobs/job-holloway');
    expect(row?.getAttribute('data-experience-object')).toBe('job');
    expect(row?.getAttribute('data-object-state')).toBe('active');
    expect(row?.getAttribute('aria-label')).toBe(
      'Holloway extension, In progress, 3 open tasks'
    );

    expect(screen.getByText('Holloway extension')).toBeTruthy();
    expect(screen.getByText('2 today')).toBeTruthy();
    expect(container.textContent).toContain('Holloway · 14 Elm Lane, Keynsham');
    expect(container.textContent).toContain('Next · Call plumber about the leak at 14 Elm');
    expect(container.textContent).toContain('4 Mar');
  });

  it('keeps a completed job quiet: no next work, and the state is text', () => {
    const { container } = render(
      <JobRow
        id="job-turner"
        name="Turner snag list"
        client="Turner"
        location="Turner House, Bradford-on-Avon"
        state="complete"
        glance="Complete"
        next={null}
        ariaLabel="Turner snag list, Complete, 0 open tasks"
      />
    );

    const row = container.querySelector('a.ins-object-row');
    expect(row?.getAttribute('data-object-state')).toBe('complete');
    expect(screen.getByText('Complete')).toBeTruthy();
    expect(container.textContent).not.toContain('Next ·');
  });

  it('keeps the register on the shared list and row grammar', () => {
    const page = read('app/jobs/page.tsx');
    expect(page).toContain("import JobRow from '@/components/jobs/JobRow'");
    expect(page).toContain('<JobRow');
    expect(page).toContain('className="ins-list-section jobs-stage"');
    expect(page).toContain('className="ins-object-list"');
    expect(page).not.toContain('className="jobs-card"');
    expect(page).not.toContain('jobs-card-grid');
  });

  it('keeps the Job detail on the shared identity and section grammar', () => {
    const detail = read('app/jobs/[jobId]/page.tsx');
    const surfaces = read('app/surfaces.css');
    expect(detail).toContain('className="job-head ins-detail-identity-panel"');
    expect(detail).toContain('job-workspace-layout');
    expect(detail).toContain('className="job-mobile-tabs"');
    expect(detail).toContain('job-head__metrics');
    expect(detail).toContain('<JobSwitcher');
    // The identity panel is neutral paper, not a colour band.
    expect(surfaces).toMatch(
      /\.job-detail-surface \.job-head \{[^}]*border: 1px solid var\(--line\)[^}]*background: var\(--paper\)/
    );
    expect(surfaces).not.toMatch(/\.job-detail-surface \.job-head \{[^}]*border-left: 4px solid/);
    // The picker reads as the page title, not as a control below it.
    expect(surfaces).toContain('.job-detail-surface .job-switcher-trigger');
    expect(surfaces).toMatch(
      /\.job-detail-surface \.job-switcher-trigger \{[^}]*font-size: clamp\(1\.4rem/
    );
  });
});
