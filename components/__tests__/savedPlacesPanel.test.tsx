// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const confirmMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/ui/confirm', () => ({ requestConfirm: confirmMock }));

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  order: vi.fn(),
  remove: vi.fn(),
}));

vi.mock('@/lib/supabaseClient', () => ({ supabase: { from: mocks.from } }));
vi.mock('@/components/LocationAutocomplete', () => ({ default: () => <div /> }));

import SavedPlacesPanel from '@/components/SavedPlacesPanel';

const place = {
  id: 'place-1',
  user_id: 'user-1',
  name: 'Brick yard',
  keywords: [],
  note: null,
  location_kind: 'supplier',
  location_text: '1 Quay Road',
  lat: null,
  lng: null,
  provider_place_id: null,
  location_verified_at: null,
  created_at: '2026-12-16T00:00:00.000Z',
  updated_at: '2026-12-16T00:00:00.000Z',
};

afterEach(() => {
  confirmMock.mockReset();
  confirmMock.mockResolvedValue(true);
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function setup() {
  mocks.order.mockResolvedValue({ data: [place], error: null });
  mocks.remove.mockReturnValue({
    eq: () => ({ eq: async () => ({ error: null }) }),
  });
  mocks.from.mockReturnValue({
    select: () => ({ eq: () => ({ order: mocks.order }) }),
    delete: mocks.remove,
  });
}

describe('Preferences saved places', () => {
  it('shows Delete as a danger action and keeps the place when cancelled', async () => {
    setup();
    render(<SavedPlacesPanel userId="user-1" />);
    await screen.findByText('Brick yard');
    confirmMock.mockResolvedValueOnce(false);

    const button = screen.getByRole('button', { name: 'Delete Brick yard' });
    expect(button.className).toContain('btn-danger');
    fireEvent.click(button);
    await waitFor(() => expect(confirmMock).toHaveBeenCalled());

    expect(mocks.remove).not.toHaveBeenCalled();
    expect(screen.getByText('Brick yard')).toBeTruthy();
  });

  it('deletes the place only after confirmation', async () => {
    setup();
    render(<SavedPlacesPanel userId="user-1" />);
    await screen.findByText('Brick yard');
    confirmMock.mockResolvedValueOnce(true);

    fireEvent.click(screen.getByRole('button', { name: 'Delete Brick yard' }));

    await waitFor(() => expect(mocks.remove).toHaveBeenCalled());
    expect(await screen.findByText('Place deleted.')).toBeTruthy();
    expect(screen.queryByText('Brick yard')).toBeNull();
  });
});
