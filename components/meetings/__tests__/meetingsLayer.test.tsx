// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import MeetingObjectLink from '@/components/MeetingObjectLink';
import type { Meeting } from '@/lib/meetingTypes';

afterEach(() => cleanup());

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

const meeting = {
  id: 'meeting-1',
  user_id: 'user-1',
  text: 'Survey with the Bramble builder',
  start_time: '2026-03-02T09:30:00.000Z',
  duration_mins: 45,
  location_text: 'Bramble Close, Bath',
  job_id: 'job-1',
  source: 'planned',
  kind: 'meeting',
  status: 'scheduled',
} as unknown as Meeting;

describe('Meetings layer contract', () => {
  it('renders a meeting as one shared object row', () => {
    const { container } = render(
      <MeetingObjectLink
        meeting={meeting}
        jobName="Bramble Close bathroom"
        pressure="soon"
        openActionCount={2}
        timeWindow="9:30–10:15"
      />
    );

    const row = container.querySelector('a.ins-object-row');
    expect(row).toBeTruthy();
    expect(row?.getAttribute('href')).toBe('/meetings/meeting-1');
    expect(row?.getAttribute('data-experience-object')).toBe('meeting');
    expect(row?.getAttribute('data-object-state')).toBe('soon');
    expect(container.querySelector('.meeting-row__marker')).toBeTruthy();

    expect(screen.getByText('Survey with the Bramble builder')).toBeTruthy();
    expect(container.textContent).toContain('9:30–10:15');
    expect(container.textContent).toContain('2 open');
    expect(container.textContent).toContain('Bramble Close bathroom · Bramble Close, Bath');
  });

  it('keeps a past record past when it still has open actions', () => {
    const { container } = render(
      <MeetingObjectLink
        meeting={{ ...meeting, status: 'completed' }}
        jobName={null}
        pressure="open"
        phase="past"
        openActionCount={1}
        closeReason="1 open action"
        timeWindow="Yesterday · 45m"
      />
    );

    const row = container.querySelector('a.ins-object-row');
    expect(row?.getAttribute('data-object-state')).toBe('past');
    const label = row?.getAttribute('aria-label') ?? '';
    expect(label).toContain('past');
    expect(label).not.toContain('upcoming');
    expect(label).toContain('1 open action');
    expect(container.textContent).toContain('1 open action');
  });

  it('states why a past record sits in To close', () => {
    const { container } = render(
      <MeetingObjectLink
        meeting={{ ...meeting, status: 'scheduled' }}
        jobName={null}
        pressure="open"
        openActionCount={0}
        closeReason="Not marked done"
        timeWindow="Yesterday · 45m"
      />
    );

    expect(container.textContent).toContain('Not marked done');
    expect(
      container
        .querySelector('[data-experience-object="meeting"]')
        ?.getAttribute('aria-label')
    ).toContain('Yesterday · 45m');
  });

  it('uses one detail frame with shared record, sheets and lights in the page', () => {
    const detail = read('app/meetings/[meetingId]/page.tsx');
    expect(detail).toContain('<MeetingRecordHero');
    expect(detail).toContain('<CommitmentFacts');
    expect(detail).toContain('<CommitmentOutcomes');
    expect(detail).toContain('<CommitmentRecordPanel');
    expect(detail).toContain('<DepthSheet');
    expect(detail).toContain('<MeetingEditSheet');
    expect(detail).toContain('buildCommitmentPlan');
    expect(detail).not.toContain('<MeetingFollowThrough');
    expect(detail).not.toContain('window.confirm');
    expect(detail).toContain("sheetPanel === 'delete' ? 'Delete commitment'");
  });

  it('keeps the list and new detail on the shared ruled grammar', () => {
    const page = read('app/meetings/page.tsx');
    const css = read('app/meetings/meetings.css');
    const detail = read('app/meetings/[meetingId]/page.tsx');
    const hero = read('components/meetings/MeetingRecordHero.tsx');
    expect(page).toContain('meeting-section ins-list-section');
    expect(page).toContain('meeting-list ins-object-list');
    expect(page).not.toContain('meeting-section-heading');
    // List rows remain ruled, not boxed.
    expect(css).toMatch(/\.meetings-shell \.ins-object-row \{[^}]*border-bottom: 1px solid var\(--line\)/);
    expect(css).not.toMatch(/\.meetings-shell \.ins-object-row \{[^}]*border-radius: 14px/);
    // Detail blocks are ruled, not boxed.
    expect(css).toMatch(/\.commitment-detail \.commitment-block \{[^}]*border-top: 1px solid var\(--line\)/);
    expect(hero).toContain('className="meeting-detail-title commitment-brief__title"');
    expect(detail).not.toContain('shape="appointment"');
  });
});
