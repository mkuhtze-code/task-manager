// @vitest-environment happy-dom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  authedGet: vi.fn(),
  authedFetch: vi.fn(),
  authedSend: vi.fn(),
}));

vi.mock('@/lib/authedFetch', () => ({
  authedGet: mocks.authedGet,
  authedFetch: mocks.authedFetch,
  authedSend: mocks.authedSend,
}));

import TeamsPanel from '@/components/TeamsPanel';

const CREW = { teamId: 'team-1', teamName: 'Crew', role: 'owner' };
const STUDIO = { teamId: 'team-2', teamName: 'Studio', role: 'member' };
const STUDIO_INVITE = { teamId: 'team-2', teamName: 'Studio', role: 'member' };

function listResponse(data: unknown) {
  return Promise.resolve({ ok: true, status: 200, data });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.authedFetch.mockResolvedValue({ team: {} });
  mocks.authedSend.mockResolvedValue({ ok: true, status: 201, data: {} });
});

describe('TeamsPanel', () => {
  it('shows owned teams and pending invites', async () => {
    mocks.authedGet.mockImplementation((url: string) =>
      url === '/api/teams'
        ? listResponse({ teams: [CREW] })
        : listResponse({ invites: [STUDIO_INVITE] })
    );

    render(<TeamsPanel />);

    expect(await screen.findByText('Crew')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: /Crew/ }).getAttribute('href')
    ).toContain('/teams/team-1');
    expect(screen.getByText('You are the owner.')).toBeTruthy();
    expect(await screen.findByText('You will join as member.')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Accept invite to Studio' })
    ).toBeTruthy();
  });

  it('moves an accepted invite into the team list', async () => {
    let teamReads = 0;
    mocks.authedGet.mockImplementation((url: string) => {
      if (url === '/api/teams') {
        teamReads += 1;
        return listResponse({
          teams: teamReads === 1 ? [CREW] : [CREW, STUDIO],
        });
      }
      return listResponse({ invites: [STUDIO_INVITE] });
    });

    render(<TeamsPanel />);

    fireEvent.click(
      await screen.findByRole('button', { name: 'Accept invite to Studio' })
    );

    await waitFor(() =>
      expect(mocks.authedFetch).toHaveBeenCalledWith(
        '/api/teams/team-2/members/accept',
        {}
      )
    );
    const status = await screen.findByRole('status');
    expect(status.textContent).toBe('You joined Studio.');
    expect(await screen.findByText('You are a member.')).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Accept invite to Studio' })
    ).toBeNull();
  });

  it('creates a team and reloads the list', async () => {
    let teamReads = 0;
    mocks.authedGet.mockImplementation((url: string) => {
      if (url === '/api/teams') {
        teamReads += 1;
        return listResponse({ teams: teamReads === 1 ? [] : [CREW] });
      }
      return listResponse({ invites: [] });
    });
    mocks.authedSend.mockResolvedValue({
      ok: true,
      status: 201,
      data: { team: { id: 'team-1', name: 'Crew' } },
    });

    render(<TeamsPanel />);

    fireEvent.change(await screen.findByLabelText('Team name'), {
      target: { value: 'Crew' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create team' }));

    await waitFor(() =>
      expect(mocks.authedSend).toHaveBeenCalledWith('/api/teams', 'POST', {
        name: 'Crew',
      })
    );
    const status = await screen.findByRole('status');
    expect(status.textContent).toBe('Crew is ready.');
    expect(await screen.findByText('You are the owner.')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: /Crew/ }).getAttribute('href')
    ).toContain('/teams/team-1');
  });

  it('shows the create error and keeps the name', async () => {
    mocks.authedGet.mockImplementation((url: string) =>
      url === '/api/teams'
        ? listResponse({ teams: [] })
        : listResponse({ invites: [] })
    );
    mocks.authedSend.mockResolvedValue({
      ok: false,
      status: 403,
      data: { error: 'Teams require a Dokkit plan.' },
    });

    render(<TeamsPanel />);

    const nameInput = (await screen.findByLabelText(
      'Team name'
    )) as HTMLInputElement;
    fireEvent.change(nameInput, { target: { value: 'Crew' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create team' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Teams require a Dokkit plan.');
    expect(nameInput.value).toBe('Crew');
  });

  it('shows both empty states', async () => {
    mocks.authedGet.mockImplementation((url: string) =>
      url === '/api/teams'
        ? listResponse({ teams: [] })
        : listResponse({ invites: [] })
    );

    render(<TeamsPanel />);

    expect(await screen.findByText('You are not in a team yet.')).toBeTruthy();
    expect(
      await screen.findByText(/No pending invites\. If someone invited you/)
    ).toBeTruthy();
  });

  it('keeps the invites visible when the team list fails', async () => {
    mocks.authedGet.mockImplementation((url: string) =>
      url === '/api/teams'
        ? Promise.resolve({
            ok: false,
            status: 500,
            data: { error: 'Could not load teams.' },
          })
        : listResponse({ invites: [STUDIO_INVITE] })
    );

    render(<TeamsPanel />);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Could not load teams.');
    expect(
      screen.getByRole('button', { name: 'Accept invite to Studio' })
    ).toBeTruthy();
  });
});
