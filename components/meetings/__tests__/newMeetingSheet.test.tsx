// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Job } from '@/lib/jobTypes';

vi.mock('@/components/MicButton', () => ({
  default: () => <button type="button" className="mic-btn" aria-label="Dictate by voice" />,
}));

vi.mock('@/components/LocationAutocomplete', () => ({
  default: ({
    value,
    onChange,
    placeholder,
    id,
    'aria-label': ariaLabel,
  }: {
    value: string;
    onChange: (text: string) => void;
    placeholder?: string;
    id?: string;
    'aria-label'?: string;
  }) => (
    <input
      id={id}
      aria-label={ariaLabel ?? placeholder}
      value={value}
      placeholder={placeholder}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));

vi.mock('@/lib/speech', () => ({
  processCaptureSpeech: (input: { text: string }) => input,
}));

vi.mock('@/hooks/useCaptureSpeech', () => ({
  textForCaptureField: (result: { text: string }) => result.text,
}));

import { NewMeetingSheet } from '@/components/MeetingSheets';

const JOBS = [
  { id: 'job-ashworth', name: 'Ashworth kitchen refit' },
  { id: 'job-holloway', name: 'Holloway extension' },
] as unknown as Job[];

function renderSheet(overrides: Partial<React.ComponentProps<typeof NewMeetingSheet>> = {}) {
  const props: React.ComponentProps<typeof NewMeetingSheet> = {
    saving: false,
    jobs: JOBS,
    onClose: vi.fn(),
    onCreate: vi.fn(),
    ...overrides,
  };
  render(<NewMeetingSheet {...props} />);
  return props;
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('NewMeetingSheet language', () => {
  it('uses one word for the chosen kind in the heading, helper and submit button', () => {
    renderSheet();
    expect(screen.getByRole('heading', { level: 2, name: 'New meeting' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add meeting' })).toBeTruthy();
    expect(
      screen.queryByText('Describe it in your own words and Dokkit fills in the date, time and place.'),
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'About meeting capture' }));
    expect(
      screen.getByText('Describe it in your own words and Dokkit fills in the date, time and place.'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'About meeting capture' }));
    expect(screen.queryByText(/Record a commitment/i)).toBeNull();
    expect(screen.queryByText(/Give this meeting a starting point/i)).toBeNull();

    const type = screen.getByLabelText('Type') as HTMLSelectElement;
    const cases: Array<[string, string]> = [
      ['appointment', 'appointment'],
      ['meeting', 'meeting'],
      ['call', 'call'],
      ['inspection', 'inspection'],
      ['event', 'event'],
      ['booking', 'booking'],
      ['other', 'commitment'],
    ];
    for (const [value, word] of cases) {
      fireEvent.change(type, { target: { value } });
      expect(screen.getByRole('heading', { level: 2, name: `New ${word}` })).toBeTruthy();
      expect(screen.getByRole('button', { name: `Add ${word}` })).toBeTruthy();
      if (value !== 'other') {
        const visibleCopy = Array.from(document.querySelectorAll('.meeting-create-sheet *'))
          .filter((el) => el.children.length === 0 && el.tagName !== 'OPTION' && el.getAttribute('aria-hidden') !== 'true')
          .map((el) => el.textContent ?? '')
          .join(' ');
        expect(visibleCopy).not.toMatch(/commitment/i);
      }
    }
  });

  it('shows the When summary in a readable form and keeps it in step with the details', () => {
    renderSheet({ initialDate: '2026-12-17' });
    expect(screen.getByText('17 Dec 2026 · No fixed time · 30 min')).toBeTruthy();
    expect(screen.queryByText(/2026-12-17/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Time, place, job and notes/ }));
    expect((screen.getByLabelText('Date') as HTMLInputElement).value).toBe('2026-12-17');
    fireEvent.change(screen.getByLabelText('Time (optional)'), { target: { value: '14:30' } });
    fireEvent.change(screen.getByLabelText('Duration'), { target: { value: '1h' } });
    expect(screen.getByText('17 Dec 2026 · 2:30 pm · 1 hr')).toBeTruthy();
  });

  it('gives every optional detail field its own label and keeps the job picker', () => {
    renderSheet({ initialDate: '2026-12-17' });
    fireEvent.click(screen.getByRole('button', { name: /Time, place, job and notes/ }));

    expect(screen.getByLabelText('Date')).toBeTruthy();
    expect(screen.getByLabelText('Time (optional)')).toBeTruthy();
    expect(screen.getByLabelText('Duration')).toBeTruthy();
    expect(screen.getByLabelText('Where (optional)')).toBeTruthy();
    expect(screen.getByLabelText('Notes (optional)')).toBeTruthy();
    expect(screen.getByText('Job (optional)')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Choose a job' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ashworth kitchen refit' }));
    expect(document.querySelector('.meeting-create-when__job')?.textContent).toContain('Ashworth kitchen refit');
    expect(document.querySelector('.meeting-create-job__name')?.textContent).toBe('Ashworth kitchen refit');

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.getByRole('button', { name: 'Choose a job' })).toBeTruthy();
    expect(document.querySelector('.meeting-create-when__job')).toBeNull();
  });
});

describe('NewMeetingSheet behaviour', () => {
  it('submits the chosen kind and every field in the payload', () => {
    const onCreate = vi.fn();
    renderSheet({ initialDate: '2026-12-17', initialTime: '14:00', onCreate });
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'appointment' } });
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Dentist check-up' } });
    fireEvent.change(screen.getByLabelText('Attendees'), { target: { value: 'Sam, sam@example.com; Jamie' } });

    fireEvent.click(screen.getByRole('button', { name: /time, place, job and notes/i }));
    fireEvent.change(screen.getByLabelText('Duration'), { target: { value: '45m' } });
    fireEvent.change(screen.getByLabelText('Where (optional)'), { target: { value: '12 Milsom Street, Bath' } });
    fireEvent.change(screen.getByLabelText('Notes (optional)'), { target: { value: 'Bring the referral letter' } });
    fireEvent.click(screen.getByRole('button', { name: 'Choose a job' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ashworth kitchen refit' }));

    fireEvent.click(screen.getByRole('button', { name: 'Add appointment' }));

    expect(onCreate).toHaveBeenCalledTimes(1);
    const payload = onCreate.mock.calls[0][0];
    expect(payload).toMatchObject({
      text: 'Dentist check-up',
      kind: 'appointment',
      durationMins: 45,
      jobId: 'job-ashworth',
      locationText: '12 Milsom Street, Bath',
      lat: null,
      lng: null,
      notes: 'Bring the referral letter',
      participants: ['Sam', 'sam@example.com', 'Jamie'],
    });
    expect(payload.startTime).toMatch(/^2026-12-17T14:00/);
    expect(payload.plannedDate).toBeNull();
  });

  it('submits a day-only meeting with the chosen day and no start time', () => {
    const onCreate = vi.fn();
    renderSheet({ initialDate: '2026-12-19', onCreate });
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Call Sam' } });
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'call' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add call' }));
    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(onCreate.mock.calls[0][0]).toMatchObject({
      text: 'Call Sam',
      kind: 'call',
      startTime: null,
      plannedDate: '2026-12-19',
    });
  });

  it('shows the smart parse preview, fills the When summary and resolves a job', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 2, 2, 9, 0, 0));
    renderSheet({ initialDate: '', initialTime: '' });

    fireEvent.change(screen.getByLabelText('Description'), {
      target: { value: 'Dentist tomorrow at 2pm' },
    });
    const panel = document.querySelector('.unified-thought-panel');
    expect(panel).not.toBeNull();
    expect(panel?.textContent).toContain('Title: Dentist');
    expect(panel?.textContent).toContain('3 Mar 2026');
    expect(panel?.textContent).toContain('2 pm');
    expect(screen.getByText('3 Mar 2026 · 2 pm · 30 min')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Description'), {
      target: { value: 'Meeting with Tim at Ashworth kitchen refit tomorrow at 2pm' },
    });
    expect(screen.getByText(/Do you mean/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    expect(document.querySelector('.meeting-create-when__job')?.textContent).toContain('Ashworth kitchen refit');
  });

  it('submits the owner check-in title as a booking at 2pm, not 2am', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 18, 9, 0, 0));
    const onCreate = vi.fn();
    renderSheet({ initialDate: '', initialTime: '', onCreate });
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'booking' } });
    fireEvent.change(screen.getByLabelText('Description'), {
      target: { value: 'Check in to hotel at 2pm tomorrow for the fiji trip' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add booking' }));
    expect(onCreate).toHaveBeenCalledTimes(1);
    const payload = onCreate.mock.calls[0][0];
    expect(payload.startTime).toMatch(/^2026-12-19T14:00/);
    expect(payload.durationMins).toBe(30);
  });

  it('keeps focus safe actions: validation, saving state, focus and Escape close', () => {
    const onClose = vi.fn();
    const onCreate = vi.fn();
    renderSheet({ onClose, onCreate });

    expect(screen.getByLabelText('Description')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add meeting' }));
    expect(screen.getByRole('alert').textContent).toBe('Add a description');
    expect(onCreate).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    cleanup();
    renderSheet({ saving: true });
    const saving = screen.getByRole('button', { name: 'Saving…' }) as HTMLButtonElement;
    expect(saving.disabled).toBe(true);
  });
});
