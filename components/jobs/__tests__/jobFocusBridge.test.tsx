// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import JobFocusBridge from '@/components/jobs/JobFocusBridge';

afterEach(() => cleanup());

describe('JobFocusBridge', () => {
  it('offers a direct path to place the next task on Today', () => {
    const onPutOnToday = vi.fn();
    render(
      <JobFocusBridge
        taskText="Send the material warranty"
        context="12 Munstead Flashing"
        remainingLabel="25m"
        isOnToday={false}
        onPutOnToday={onPutOnToday}
        onAddTask={vi.fn()}
      />
    );

    expect(screen.getByText('Send the material warranty')).toBeTruthy();
    expect(screen.getByText(/25m remaining · Not on Today/)).toBeTruthy();
    fireEvent.click(screen.getByTestId('job-next-task-on-today'));
    expect(onPutOnToday).toHaveBeenCalledTimes(1);
  });

  it('shows the existing Today placement without offering a duplicate action', () => {
    render(
      <JobFocusBridge
        taskText="Confirm access"
        context={null}
        remainingLabel="15m"
        isOnToday
        onPutOnToday={vi.fn()}
        onAddTask={vi.fn()}
      />
    );

    expect(screen.getByRole('status').textContent).toContain('On Today');
    expect(screen.queryByTestId('job-next-task-on-today')).toBeNull();
  });

  it('offers first-task capture when the job has no open task', () => {
    const onAddTask = vi.fn();
    render(
      <JobFocusBridge
        taskText={null}
        context={null}
        remainingLabel={null}
        isOnToday={false}
        onPutOnToday={vi.fn()}
        onAddTask={onAddTask}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Add first task/ }));
    expect(onAddTask).toHaveBeenCalledTimes(1);
  });
});
