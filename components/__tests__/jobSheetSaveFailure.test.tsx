// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { JobEditSheet } from '@/components/JobSheets';
import type { Job } from '@/lib/jobTypes';

afterEach(() => cleanup());

const job: Job = {
  id: 'job-42',
  name: 'Holloway extension',
  client: 'Holloway Builders',
  location_text: '12 Elm Street',
  lat: null,
  lng: null,
  scheduled_date: null,
  created_at: '2026-10-01T00:00:00.000Z',
};

function renderSheet(onSave: () => Promise<boolean>, onClose = vi.fn()) {
  render(
    <JobEditSheet
      job={job}
      saving={false}
      context={{ openTasks: 0, doneTasks: 0, meetings: 0, userId: null }}
      onClose={onClose}
      onSave={onSave}
      onDelete={vi.fn()}
    />
  );
  return { onClose };
}

describe('JobEditSheet failed save', () => {
  it('shows an alert in the sheet, keeps the saved client value and stays open', async () => {
    const onSave = vi.fn(async () => false);
    const { onClose } = renderSheet(onSave);
    const client = screen.getByLabelText('Client') as HTMLInputElement;
    expect(client.value).toBe('Holloway Builders');

    fireEvent.change(client, { target: { value: 'Old client' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/could not save/i);
    expect(screen.getByRole('dialog', { name: 'Job' })).toBeTruthy();
    expect(client.value).toBe('Holloway Builders');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not close the sheet on an outside tap when the save fails', async () => {
    const onSave = vi.fn(async () => false);
    const { onClose } = renderSheet(onSave);
    const client = screen.getByLabelText('Client') as HTMLInputElement;
    fireEvent.change(client, { target: { value: 'Old client' } });

    const backdrop = screen.getByRole('dialog', { name: 'Job' }).parentElement as HTMLElement;
    fireEvent.click(backdrop);

    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/could not save/i));
    expect(screen.getByRole('dialog', { name: 'Job' })).toBeTruthy();
    expect(client.value).toBe('Holloway Builders');
    expect(onClose).not.toHaveBeenCalled();
  });
});
