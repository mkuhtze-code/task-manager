import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import SurfaceDatePicker from '@/components/SurfaceDatePicker';

describe('SurfaceDatePicker', () => {
  it('keeps the compact trigger visible and opens the date carousel as a dialog', () => {
    render(<SurfaceDatePicker selectedDate="2026-10-30" onChange={() => undefined} />);
    expect(screen.getByRole('button', { name: 'Select date' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Select date' }));
    expect(screen.getByRole('dialog', { name: 'Choose a date' })).toBeTruthy();
    expect(screen.getByRole('tablist', { name: 'Filter by date' })).toBeTruthy();
  });

  it('dismisses on the close control and restores the trigger', () => {
    render(<SurfaceDatePicker selectedDate={null} onChange={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Select date' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: 'Choose a date' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Select date' })).toBeTruthy();
  });

  it('dismisses when the backdrop is clicked', () => {
    const { container } = render(<SurfaceDatePicker selectedDate={null} onChange={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Select date' }));
    const backdrop = container.querySelector('.surface-date-picker-backdrop');
    expect(backdrop).toBeTruthy();
    fireEvent.click(backdrop!);
    expect(screen.queryByRole('dialog', { name: 'Choose a date' })).toBeNull();
  });
});
