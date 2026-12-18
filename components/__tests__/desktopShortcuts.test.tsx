// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const push = vi.fn();
let pathname = '/jobs';
vi.mock('next/navigation', () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push }),
}));
const requestCaptureOpen = vi.fn();
vi.mock('@/lib/captureOpen', () => ({
  requestCaptureOpen: () => requestCaptureOpen(),
}));

import DesktopCommandLayer from '@/components/DesktopCommandLayer';

afterEach(() => {
  cleanup();
  push.mockReset();
  requestCaptureOpen.mockReset();
  pathname = '/jobs';
});

describe('desktop command layer', () => {
  it('opens the shortcut help sheet with ? and closes on Escape', () => {
    render(<DesktopCommandLayer />);
    fireEvent.keyDown(document, { key: '?' });
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeTruthy();
    expect(screen.getByText('Capture a thought')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).toBeNull();
  });

  it('opens Capture from another surface through the Today capture query', () => {
    render(<DesktopCommandLayer />);
    fireEvent.keyDown(document, { key: 'c' });
    expect(push).toHaveBeenCalledWith('/?capture=1');
  });

  it('uses the registered Capture action on Today', () => {
    pathname = '/';
    render(<DesktopCommandLayer />);
    fireEvent.keyDown(document, { key: 'c' });
    expect(requestCaptureOpen).toHaveBeenCalledTimes(1);
    expect(push).not.toHaveBeenCalled();
  });

  it('opens action search with / and task actions with d and s', () => {
    const search = vi.fn();
    const taskAction = vi.fn();
    window.addEventListener('dokkit:open-quick-switcher', search);
    window.addEventListener('dokkit:task-action', taskAction);
    render(<DesktopCommandLayer />);
    fireEvent.keyDown(document, { key: '/' });
    fireEvent.keyDown(document, { key: 'd' });
    fireEvent.keyDown(document, { key: 's' });
    expect(search).toHaveBeenCalledTimes(1);
    expect(taskAction).toHaveBeenCalledTimes(2);
    window.removeEventListener('dokkit:open-quick-switcher', search);
    window.removeEventListener('dokkit:task-action', taskAction);
  });

  it('navigates surfaces with g then a destination key', () => {
    render(<DesktopCommandLayer />);
    fireEvent.keyDown(document, { key: 'g' });
    fireEvent.keyDown(document, { key: 'm' });
    expect(push).toHaveBeenCalledWith('/meetings');
  });

  it('ignores shortcuts while typing in a field', () => {
    render(<><DesktopCommandLayer /><input aria-label="Notes" /></>);
    const input = screen.getByLabelText('Notes');
    input.focus();
    fireEvent.keyDown(input, { key: 'c' });
    expect(push).not.toHaveBeenCalled();
  });
});
