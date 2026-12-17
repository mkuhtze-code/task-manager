// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MeetingCaptureDock from '@/components/MeetingCaptureDock';

afterEach(() => cleanup());
beforeEach(() => window.sessionStorage.clear());

function props() {
  return {
    meetingId: 'meeting-1',
    saving: false,
    recording: false,
    captureError: null,
    draftText: '',
    draftMedia: [],
    onTextChange: vi.fn(),
    onAddPhoto: vi.fn(),
    onToggleVoice: vi.fn(),
    onRemoveMedia: vi.fn(),
    onSubmitObservation: vi.fn(async () => true),
    onSubmitDecision: vi.fn(async () => {}),
    onSubmitAction: vi.fn(async () => {}),
    onSubmitAttendee: vi.fn(async () => {}),
    observationOpen: true,
    onBeginObservation: vi.fn(),
  };
}

describe('MeetingCaptureDock kind presets', () => {
  it('opens a call in Table mode with call words, and keeps Site/Table reachable', async () => {
    const base = props();
    render(<MeetingCaptureDock {...base} preset="call" />);

    const table = screen.getByRole('button', { name: 'Table' });
    expect(table.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Site' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'What was said' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Person' })).toBeTruthy();
    expect(screen.getByPlaceholderText('What did the caller say?')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Person' }));
    expect(screen.getByRole('button', { name: 'Add person' })).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText('Person name'), { target: { value: 'Jamie' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add person' }));
    await waitFor(() => expect(base.onSubmitAttendee).toHaveBeenCalledWith('Jamie'));

    fireEvent.click(screen.getByRole('button', { name: 'Site' }));
    expect(screen.getByRole('button', { name: 'Site' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Table' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Note' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Customer' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Us' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'What was said' })).toBeNull();
  });

  it('opens a meeting in Table mode with discussion words', () => {
    render(<MeetingCaptureDock {...props()} preset="meeting" />);
    expect(screen.getByRole('button', { name: 'Table' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Discussion' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Attendee' })).toBeTruthy();
    expect(screen.getByPlaceholderText('Discussion point — what was said?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Attendee' }));
    expect(screen.getByPlaceholderText('Attendee name')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add attendee' })).toBeTruthy();
  });

  it('opens an inspection in Site mode with Finding', () => {
    render(<MeetingCaptureDock {...props()} preset="inspection" />);
    expect(screen.getByRole('button', { name: 'Site' }).getAttribute('aria-pressed')).toBe('true');
    const finding = screen.getByRole('button', { name: 'Finding' });
    fireEvent.click(finding);
    expect(screen.getByPlaceholderText('What did you find?')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
  });

  it('submits a decision and an action with the dock callbacks', async () => {
    const base = props();
    render(<MeetingCaptureDock {...base} preset="call" />);
    fireEvent.click(screen.getByRole('button', { name: 'Decision' }));
    fireEvent.change(screen.getByPlaceholderText('Decision — what was agreed?'), {
      target: { value: 'Use oak' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Log decision' }));
    await waitFor(() => expect(base.onSubmitDecision).toHaveBeenCalledWith('Use oak'));

    fireEvent.click(screen.getByRole('button', { name: 'Action' }));
    fireEvent.change(screen.getByPlaceholderText('Action — who does what by when?'), {
      target: { value: 'Call Jamie' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Log action' }));
    await waitFor(() => expect(base.onSubmitAction).toHaveBeenCalledWith('Call Jamie'));
  });
});
