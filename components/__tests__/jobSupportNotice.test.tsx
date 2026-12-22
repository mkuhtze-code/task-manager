// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import JobSupportNotice from '@/components/jobs/JobSupportNotice';

afterEach(() => cleanup());

describe('JobSupportNotice', () => {
  it('shows one quiet line with a retry and stays out of the detail-state card style', () => {
    const onRetry = vi.fn();
    const { container } = render(
      <JobSupportNotice warnings={["Saved Job name recognition couldn't load"]} onRetry={onRetry} />
    );
    expect(screen.getByText("Saved Job name recognition couldn't load")).toBeTruthy();
    expect(container.querySelector('.ins-detail-state')).toBeNull();
    expect(container.querySelector('.job-support-line')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('renders nothing when there are no warnings', () => {
    const { container } = render(<JobSupportNotice warnings={[]} onRetry={() => {}} />);
    expect(container.textContent).toBe('');
  });
});
