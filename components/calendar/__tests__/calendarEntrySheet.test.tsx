// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CalendarLensItem } from '@/lib/calendar/lens';

const m = vi.hoisted(() => ({ authedSend: vi.fn() }));
vi.mock('@/lib/authedFetch', () => ({ authedSend: (...args: unknown[]) => m.authedSend(...args) }));

import CalendarEntrySheet from '@/components/calendar/CalendarEntrySheet';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function busyItem(): CalendarLensItem {
  return {
    key: '2026-03-02:event-1',
    recordId: 'event-1',
    origin: 'calendar',
    layer: 'external',
    kind: 'block',
    title: 'Supplier call',
    startAt: new Date(2026, 2, 2, 10, 0),
    endAt: new Date(2026, 2, 2, 11, 0),
    allDay: false,
    readOnly: true,
    href: null,
    location: null,
    status: 'confirmed',
    description: null,
    minutes: 60,
    durationMins: 60,
    estimateMins: null,
  };
}

function openSheet(overrides: Partial<React.ComponentProps<typeof CalendarEntrySheet>> = {}) {
  const onCreated = vi.fn();
  const onClose = vi.fn();
  const onChooseTask = vi.fn();
  render(
    <CalendarEntrySheet
      open
      dayKey="2026-03-02"
      dayItems={[busyItem()]}
      jobs={[{ id: 'job-1', name: 'Ashworth roof' }]}
      onClose={onClose}
      onCreated={onCreated}
      onChooseTask={onChooseTask}
      {...overrides}
    />,
  );
  return { onCreated, onClose, onChooseTask };
}

describe('CalendarEntrySheet', () => {
  it('defaults to the viewed day and creates a shared Dokkit meeting through /api/meetings', async () => {
    m.authedSend.mockResolvedValue({
      ok: true,
      status: 201,
      data: { id: 'meeting-new', text: 'Site visit', updated_at: '2026-03-02T09:00:00.000Z' },
    });
    const { onCreated } = openSheet();

    expect((screen.getByLabelText('Day') as HTMLInputElement).value).toBe('2026-03-02');
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Site visit' } });
    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '09:00' } });
    fireEvent.change(screen.getByLabelText('Minutes'), { target: { value: '45' } });
    fireEvent.change(screen.getByLabelText('Job'), { target: { value: 'job-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save meeting' }));

    await waitFor(() => expect(m.authedSend).toHaveBeenCalledWith('/api/meetings', 'POST', expect.objectContaining({
      text: 'Site visit',
      kind: 'meeting',
      status: 'scheduled',
      durationMins: 45,
      jobId: 'job-1',
    })));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(expect.objectContaining({ id: 'meeting-new' })));
  });

  it('shows the named clash and offers the next free time instead of saving twice', async () => {
    m.authedSend.mockResolvedValue({
      ok: false,
      status: 409,
      data: { error: 'This time overlaps "Supplier call". Choose another time.', overlaps: [{ title: 'Supplier call' }] },
    });
    openSheet();
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Site visit' } });
    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '10:30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save meeting' }));

    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Supplier call'));
    fireEvent.click(screen.getByRole('button', { name: 'Use next free time' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect((screen.getByLabelText('Start') as HTMLInputElement).value).toBe('11:00');
  });

  it('hands a task to the shared capture sheet with the viewed day', () => {
    const { onChooseTask, onClose } = openSheet();
    fireEvent.click(screen.getByRole('tab', { name: 'Task' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open task capture' }));
    expect(onChooseTask).toHaveBeenCalledWith('2026-03-02');
    expect(onClose).not.toHaveBeenCalled();
  });
});
