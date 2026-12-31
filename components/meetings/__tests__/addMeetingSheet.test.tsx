// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AddMeetingSheet from '@/components/meetings/AddMeetingSheet';

afterEach(() => cleanup());

describe('AddMeetingSheet', () => {
  it('shows the plain fields and submits one shared meeting payload', () => {
    const onCreate = vi.fn();
    render(<AddMeetingSheet saving={false} initialDate="2026-12-18" onClose={vi.fn()} onCreate={onCreate} />);

    expect(screen.getByRole('heading', { name: 'New meeting' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Site visit' } });
    fireEvent.change(screen.getByLabelText('Time (optional)'), { target: { value: '14:00' } });
    fireEvent.change(screen.getByLabelText('Duration (minutes)'), { target: { value: '45' } });
    fireEvent.change(screen.getByLabelText('Place'), { target: { value: '12 Milsom Street, Bath' } });
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'Bring the keys' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add meeting' }));

    expect(onCreate).toHaveBeenCalledTimes(1);
    const payload = onCreate.mock.calls[0][0];
    expect(payload).toMatchObject({
      text: 'Site visit', kind: 'meeting', durationMins: 45,
      locationText: '12 Milsom Street, Bath', notes: 'Bring the keys',
      jobId: null, lat: null, lng: null, participants: [],
    });
    expect(payload.startTime).toMatch(/^2026-12-18T14:00/);
    expect(payload.plannedDate).toBeNull();
  });

  it('saves a day-only meeting when time is empty and supports appointment kind', () => {
    const onCreate = vi.fn();
    render(<AddMeetingSheet saving={false} initialDate="2026-12-19" onClose={vi.fn()} onCreate={onCreate} />);
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'appointment' } });
    expect(screen.getByRole('heading', { name: 'New appointment' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Dentist' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add appointment' }));
    expect(onCreate.mock.calls[0][0]).toMatchObject({
      text: 'Dentist', kind: 'appointment', startTime: null, plannedDate: '2026-12-19',
    });
  });

  it('requires a title and a valid duration', () => {
    const onCreate = vi.fn();
    render(<AddMeetingSheet saving={false} initialDate="2026-12-18" onClose={vi.fn()} onCreate={onCreate} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add meeting' }));
    expect(screen.getByRole('alert').textContent).toBe('Add a title');
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Site visit' } });
    fireEvent.change(screen.getByLabelText('Duration (minutes)'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add meeting' }));
    expect(screen.getByRole('alert').textContent).toContain('Duration');
    expect(onCreate).not.toHaveBeenCalled();
  });
});
