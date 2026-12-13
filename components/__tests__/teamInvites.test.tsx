// @vitest-environment happy-dom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  authedGet: vi.fn(),
  authedFetch: vi.fn(),
}));

vi.mock('@/lib/authedFetch', () => ({
  authedGet: mocks.authedGet,
  authedFetch: mocks.authedFetch,
}));

import TeamInvites from '@/components/TeamInvites';

const CREW = { teamId: 'team-1', teamName: 'Crew', role: 'member' };
const STUDIO = { teamId: 'team-2', teamName: 'Studio', role: 'admin' };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.authedGet.mockResolvedValue({
    ok: true,
    status: 200,
    data: { invites: [CREW, STUDIO] },
  });
  mocks.authedFetch.mockResolvedValue({ team: {} });
});

describe('TeamInvites', () => {
  it('lists pending invites with their role', async () => {
    render(<TeamInvites />);

    expect(await screen.findByText('Crew')).toBeTruthy();
    expect(screen.getByText('You will join as member.')).toBeTruthy();
    expect(screen.getByText('Studio')).toBeTruthy();
    expect(screen.getByText('You will join as admin.')).toBeTruthy();
  });

  it('accepts one invite and removes it from the list', async () => {
    render(<TeamInvites />);

    const accept = await screen.findByRole('button', {
      name: 'Accept invite to Crew',
    });
    fireEvent.click(accept);

    await waitFor(() =>
      expect(mocks.authedFetch).toHaveBeenCalledWith(
        '/api/teams/team-1/members/accept',
        {}
      )
    );
    const status = await screen.findByRole('status');
    expect(status.textContent).toBe('You joined Crew.');
    expect(
      screen.queryByRole('button', { name: 'Accept invite to Crew' })
    ).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Accept invite to Studio' })
    ).toBeTruthy();
  });

  it('declines one invite after confirmation', async () => {
    mocks.authedFetch.mockResolvedValue({ declined: true });
    render(<TeamInvites />);

    fireEvent.click(
      await screen.findByRole('button', { name: 'Decline invite to Crew' })
    );
    expect(mocks.authedFetch).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('button', { name: 'Accept invite to Crew' })
    ).toBeNull();

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Confirm decline invite to Crew',
      })
    );

    await waitFor(() =>
      expect(mocks.authedFetch).toHaveBeenCalledWith(
        '/api/teams/team-1/members/decline',
        {}
      )
    );
    const status = await screen.findByRole('status');
    expect(status.textContent).toBe('You declined the invite to Crew.');
    expect(
      screen.queryByRole('button', { name: 'Decline invite to Crew' })
    ).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Accept invite to Studio' })
    ).toBeTruthy();
  });

  it('keeps the invite when the decline fails', async () => {
    mocks.authedFetch.mockResolvedValue({
      error: 'This invite changed. Reload the page.',
    });
    render(<TeamInvites />);

    fireEvent.click(
      await screen.findByRole('button', { name: 'Decline invite to Crew' })
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Confirm decline invite to Crew',
      })
    );

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('This invite changed. Reload the page.');
    expect(
      screen.getByRole('button', { name: 'Confirm decline invite to Crew' })
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: 'Keep invite to Crew' })
    );
    expect(
      screen.getByRole('button', { name: 'Accept invite to Crew' })
    ).toBeTruthy();
  });

  it('keeps the invite when the server rejects the join', async () => {
    mocks.authedFetch.mockResolvedValue({
      error: 'This team already has 5 active seats.',
    });
    render(<TeamInvites />);

    fireEvent.click(
      await screen.findByRole('button', { name: 'Accept invite to Crew' })
    );

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('This team already has 5 active seats.');
    expect(
      screen.getByRole('button', { name: 'Accept invite to Crew' })
    ).toBeTruthy();
  });

  it('shows the empty state when there are no invites', async () => {
    mocks.authedGet.mockResolvedValue({
      ok: true,
      status: 200,
      data: { invites: [] },
    });
    render(<TeamInvites />);

    expect(
      await screen.findByText(/No pending invites\. If someone invited you/)
    ).toBeTruthy();
  });
});
