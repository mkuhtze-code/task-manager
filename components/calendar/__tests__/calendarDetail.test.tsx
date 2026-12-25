// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CalendarDetail from '@/components/calendar/CalendarDetail';
import type { CalendarLensItem } from '@/lib/calendar/lens';

afterEach(() => cleanup());

function item(overrides: Partial<CalendarLensItem> = {}): CalendarLensItem {
  return {
    key: '2026-03-02:meeting-1',
    recordId: 'meeting-1',
    origin: 'dokkit',
    layer: 'meetings',
    kind: 'block',
    title: 'Site visit',
    startAt: new Date(2026, 2, 2, 10, 0),
    endAt: new Date(2026, 2, 2, 10, 45),
    allDay: false,
    readOnly: false,
    href: '/meetings/meeting-1',
    location: 'Ashworth Road, Bath',
    status: 'confirmed',
    description: 'Bring the samples. Join at https://meet.google.com/abc-defg-hij',
    minutes: 45,
    durationMins: 45,
    estimateMins: null,
    people: ['Sam', 'Alex'],
    jobId: 'job-1',
    meetingKind: 'inspection',
    ...overrides,
  };
}

describe('CalendarDetail', () => {
  it('shows people, job, join link and edits a Dokkit meeting in place', async () => {
    const onUpdateMeeting = vi.fn(async () => ({ ok: true }));
    render(
      <CalendarDetail
        item={item()}
        meeting={{
          id: 'meeting-1',
          text: 'Site visit',
          start_time: new Date(2026, 2, 2, 10, 0).toISOString(),
          duration_mins: 45,
          updated_at: '2026-03-02T08:00:00.000Z',
        }}
        jobName="Ashworth roof"
        onUpdateMeeting={onUpdateMeeting}
        onDeleteMeeting={vi.fn(async () => ({ ok: true }))}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText(/With:/)).toBeTruthy();
    expect(screen.getByText('Sam, Alex')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ashworth roof' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Join link' }).getAttribute('href')).toBe(
      'https://meet.google.com/abc-defg-hij',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Edit meeting' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Site visit — moved' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onUpdateMeeting).toHaveBeenCalled());
    expect(onUpdateMeeting.mock.calls[0][1]).toMatchObject({
      expectedUpdatedAt: '2026-03-02T08:00:00.000Z',
      text: 'Site visit — moved',
      durationMins: 45,
    });
  });

  it('asks before deleting a meeting and then removes it through the callback', async () => {
    const onDeleteMeeting = vi.fn(async () => ({ ok: true }));
    const onClose = vi.fn();
    render(
      <CalendarDetail
        item={item()}
        meeting={{
          id: 'meeting-1',
          text: 'Site visit',
          start_time: new Date(2026, 2, 2, 10, 0).toISOString(),
          duration_mins: 45,
          updated_at: '2026-03-02T08:00:00.000Z',
        }}
        onUpdateMeeting={vi.fn(async () => ({ ok: true }))}
        onDeleteMeeting={onDeleteMeeting}
        onClose={onClose}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(screen.getByRole('alertdialog', { name: 'Confirm delete meeting' })).toBeTruthy();
    expect(onDeleteMeeting).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete meeting' }));
    await waitFor(() => expect(onDeleteMeeting).toHaveBeenCalledWith('meeting-1'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('gives a Google event a working provider link and no fake edit controls', () => {
    render(
      <CalendarDetail
        item={item({
          origin: 'calendar',
          layer: 'external',
          readOnly: true,
          href: null,
          people: [],
          jobId: null,
          externalUrl: 'https://calendar.google.com/calendar/event?eid=abc',
          startAt: new Date(2026, 2, 2, 23, 0),
          endAt: new Date(2026, 2, 3, 1, 30),
          allDay: false,
          description: null,
        })}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByRole('link', { name: 'Open in Google Calendar' }).getAttribute('href')).toBe(
      'https://calendar.google.com/calendar/event?eid=abc',
    );
    expect(screen.queryByRole('button', { name: 'Edit meeting' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    expect(screen.getByText(/2 Mar 11:00p/)).toBeTruthy();
    expect(screen.getByText(/3 Mar 1:30a/)).toBeTruthy();
  });

  it('shows a multi-day all-day range without a fake long hour count', () => {
    render(
      <CalendarDetail
        item={item({
          origin: 'calendar',
          layer: 'external',
          readOnly: true,
          href: null,
          allDay: true,
          startAt: new Date(2026, 2, 2, 0, 0),
          endAt: new Date(2026, 2, 4, 0, 0),
          durationMins: 1440,
          minutes: 0,
        })}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText(/All day · Mon 2 Mar – Tue 3 Mar/)).toBeTruthy();
  });
});
