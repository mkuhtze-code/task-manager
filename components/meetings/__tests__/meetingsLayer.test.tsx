// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import MeetingObjectLink from '@/components/MeetingObjectLink';
import MeetingRecordHero from '@/components/meetings/MeetingRecordHero';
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

  it('states the record facts and counts in the shared identity panel', () => {
    const onEdit = vi.fn();
    const { container } = render(
      <MeetingRecordHero
        windowLabel="9:30–10:15"
        locationText="Bramble Close, Bath"
        jobName="Bramble Close bathroom"
        jobHref="/jobs/job-1"
        kind="meeting"
        status="scheduled"
        attendeeCount={2}
        observationCount={3}
        decisionCount={1}
        actionCount={4}
        openActionCount={1}
        onEdit={onEdit}
      />
    );

    const panel = container.querySelector('.meeting-record-hero.ins-detail-identity-panel');
    expect(panel).toBeTruthy();
    expect(panel?.getAttribute('aria-label')).toBe('Conversation record');
    expect(panel?.textContent).toContain('Conversation record');
    expect(panel?.textContent).toContain('9:30–10:15');
    expect(panel?.textContent).toContain('Bramble Close, Bath');
    expect(container.querySelector('a[href="/jobs/job-1"]')?.textContent).toBe('Bramble Close bathroom');

    const metrics = container.querySelectorAll('.meeting-record-hero__metrics > div');
    expect(metrics).toHaveLength(4);
    expect(['2People', '3Evidence', '1Decisions', '4Actions']).toEqual(
      Array.from(metrics).map((node) => node.textContent)
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit commitment' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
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

  it('offers the done tap beside a row, never inside its link', () => {
    const onMarkDone = vi.fn();
    const { container } = render(
      <MeetingObjectLink
        meeting={{ ...meeting, status: 'scheduled' }}
        jobName={null}
        pressure="done"
        phase="past"
        openActionCount={0}
        closeReason="Not marked done"
        timeWindow="Yesterday · 45m"
        onMarkDone={onMarkDone}
      />
    );

    const button = screen.getByRole('button', {
      name: 'Mark done: Survey with the Bramble builder',
    });
    expect(button.closest('a')).toBeNull();
    fireEvent.click(button);
    expect(onMarkDone).toHaveBeenCalledTimes(1);
    expect(container.querySelector('a.ins-object-row')?.getAttribute('href')).toBe(
      '/meetings/meeting-1'
    );
  });

  it('shows no done tap when the row needs none', () => {
    render(
      <MeetingObjectLink
        meeting={meeting}
        jobName={null}
        pressure="soon"
        openActionCount={0}
        timeWindow="9:30–10:15"
      />
    );

    expect(screen.queryByRole('button')).toBeNull();
  });

  it('closes a waiting row from the list with its revision token', () => {
    const page = read('app/meetings/page.tsx');
    expect(page).toContain('authedPatch(`/api/meetings/${meeting.id}`');
    expect(page).toContain('expectedUpdatedAt: meeting.updated_at');
    expect(page).toContain("status: 'completed'");
    expect(page).toContain('onMarkDone={');
  });

  it('names the short appointment brief by its shape', () => {
    const { container } = render(
      <MeetingRecordHero
        shape="appointment"
        windowLabel="9:30–10:15"
        locationText="Bramble Close, Bath"
        jobName="Bramble Close bathroom"
        jobHref="/jobs/job-1"
        kind="appointment"
        status="scheduled"
        attendeeCount={0}
        observationCount={0}
        decisionCount={0}
        actionCount={0}
        openActionCount={0}
        onEdit={() => {}}
      />
    );

    const panel = container.querySelector('.meeting-record-hero.ins-detail-identity-panel');
    expect(panel?.getAttribute('aria-label')).toBe('Appointment brief');
    expect(panel?.textContent).toContain('Appointment brief');
    expect(panel?.textContent).toContain('9:30–10:15');
    expect(panel?.textContent).toContain('Bramble Close, Bath');
  });

  it('keeps the page title in the detail header and the panel free of a second title', () => {
    const detail = read('app/meetings/[meetingId]/page.tsx');
    expect(detail).toContain('<h1 className="app-title meeting-detail-title">{meeting.text || \'Meeting\'}</h1>');
    expect(detail).not.toContain('<MeetingFollowThrough');
  });

  it('offers a date picker when an action becomes a task', () => {
    const detail = read('app/meetings/[meetingId]/page.tsx');
    const css = read('app/meetings/meetings.css');
    expect(detail).toContain('type="date"');
    expect(detail).toContain('aria-label="Task date"');
    expect(detail).toContain('meeting-promote-date');
    expect(css).toMatch(/\.meeting-promote-date \{/);
    expect(css).toMatch(/\.meeting-promote-date input\[type="date"\] \{/);
  });

  it('adds actual time to the linked Job only when you answer', () => {
    const detail = read('app/meetings/[meetingId]/page.tsx');
    const css = read('app/meetings/meetings.css');
    expect(detail).toContain('Time on the job');
    expect(detail).toContain('Time not added');
    expect(detail).toContain('authedFetch(`/api/meetings/${meeting.id}/time`');
    expect(detail).toContain('linkedJob && meetingHasEnded(meeting)');
    expect(detail).toContain('Booked for {formatJobTimeMins(meeting.duration_mins)}');
    expect(css).toContain('.meeting-job-time');
  });

  it('keeps one client contact row for the meeting', () => {
    const detail = read('app/meetings/[meetingId]/page.tsx');
    const css = read('app/meetings/meetings.css');
    expect(detail).toContain('aria-label="Client"');
    expect(detail).toContain('No client added');
    expect(detail).toContain("from('contacts')");
    expect(detail).toContain('authedFetch(`/api/meetings/${meeting.id}/contact`');
    expect(css).toContain('.meeting-client');
  });

  it('keeps the list and detail on the shared list and section grammar', () => {
    const page = read('app/meetings/page.tsx');
    const css = read('app/meetings/meetings.css');
    expect(page).toContain('meeting-section ins-list-section');
    expect(page).toContain('meeting-list ins-object-list');
    expect(page).not.toContain('meeting-section-heading');
    // Rows are ruled, not boxed.
    expect(css).toMatch(/\.meetings-shell \.ins-object-row \{[^}]*border-bottom: 1px solid var\(--line\)/);
    expect(css).not.toMatch(/\.meetings-shell \.ins-object-row \{[^}]*border-radius: 14px/);
    // Sections are ruled, not boxed.
    expect(css).toMatch(/\.meeting-detail-surface \.meeting-record-card,[\s\S]*?border-top: 1px solid var\(--line\)/);
    expect(css).not.toMatch(/\.meeting-record-hero \{[^}]*var\(--today-hero-bg\)/);
  });
});
