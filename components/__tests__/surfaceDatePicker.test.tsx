// @vitest-environment happy-dom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import SurfaceDatePicker from '@/components/SurfaceDatePicker';
import SurfaceDateCarousel from '@/components/SurfaceDateCarousel';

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

  it('portals the open sheet outside the Today tree so it cannot inherit period-board stacking', () => {
    const { container } = render(<SurfaceDatePicker selectedDate={null} onChange={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Select date' }));

    const backdrop = document.body.querySelector('.surface-date-picker-backdrop');
    const dialog = screen.getByRole('dialog', { name: 'Choose a date' });

    expect(backdrop).toBeTruthy();
    expect(document.body.contains(backdrop)).toBe(true);
    expect(container.contains(backdrop)).toBe(false);
    expect(dialog.parentElement).toBe(backdrop);
  });

  it('dismisses when the backdrop is clicked', () => {
    render(<SurfaceDatePicker selectedDate={null} onChange={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Select date' }));
    const backdrop = document.body.querySelector('.surface-date-picker-backdrop');
    expect(backdrop).toBeTruthy();
    fireEvent.click(backdrop!);
    expect(screen.queryByRole('dialog', { name: 'Choose a date' })).toBeNull();
  });
});


describe('SurfaceDateCarousel selection', () => {
  it('does not change the selected date when scrolling settles; a tap confirms it', async () => {
    const onChange = vi.fn();
    const { container } = render(
      <SurfaceDateCarousel selectedDate="2026-10-27" onChange={onChange} />
    );
    await waitFor(() => expect(container.querySelector('.surface-date-carousel')).toBeTruthy());
    const strip = container.querySelector('.surface-date-carousel')!;
    fireEvent.scroll(strip);
    await new Promise((resolve) => setTimeout(resolve, 160));
    expect(onChange).not.toHaveBeenCalled();

    const dateTab = screen.getAllByRole('tab').find(
      (tab) => tab.getAttribute('data-date-key') !== 'all'
    )!;
    fireEvent.click(dateTab);
    expect(onChange).toHaveBeenCalledWith(dateTab.getAttribute('data-date-key'));
  });
});
