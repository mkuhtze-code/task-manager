// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { AppConfirmHost, requestConfirm } from '@/lib/ui/confirm';

afterEach(() => cleanup());

describe('app confirm sheet', () => {
  it('uses the in-app dialog and resolves true when confirmed', async () => {
    render(<AppConfirmHost />);
    let answer!: Promise<boolean>;
    act(() => {
      answer = requestConfirm({
        title: 'Delete job',
        message: 'Delete this job?',
        confirmLabel: 'Delete job',
        cancelLabel: 'Keep job',
      });
    });

    expect(await screen.findByRole('alertdialog', { name: 'Delete job' })).toBeTruthy();
    expect(screen.getByText('Delete this job?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Delete job' }));

    await waitFor(() => expect(answer).resolves.toBe(true));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('resolves false when cancelled', async () => {
    render(<AppConfirmHost />);
    let answer!: Promise<boolean>;
    act(() => {
      answer = requestConfirm({
        title: 'Remove stop',
        message: 'Remove this stop?',
        confirmLabel: 'Remove stop',
        cancelLabel: 'Keep stop',
      });
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Keep stop' }));
    await waitFor(() => expect(answer).resolves.toBe(false));
  });
});
