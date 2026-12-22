// @vitest-environment happy-dom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ authedSend: vi.fn(), authedGet: vi.fn() }));

vi.mock('@/lib/authedFetch', () => ({
  authedSend: mocks.authedSend,
  authedGet: mocks.authedGet,
}));

import TeamDetailView from '@/components/TeamDetailView';
import type { TeamDetail } from '@/lib/teams/readModel';

const TEAM: TeamDetail = {
  id: 'team-1',
  name: 'Crew',
  ownerId: 'owner-1',
  viewerRole: 'admin',
  isOwner: false,
  canInvite: true,
  canManageMembers: true,
  canDeleteTeam: false,
  activeSeats: 3,
  seatLimit: 5,
  pendingInvites: [],
  activity: [],
  members: [
    {
      userId: 'owner-1',
      role: 'admin',
      isOwner: true,
      isViewer: false,
      joinedAt: null,
      displayName: 'Owner Name',
      email: 'owner@test.local',
    },
    {
      userId: 'admin-1',
      role: 'admin',
      isOwner: false,
      isViewer: true,
      joinedAt: null,
      displayName: 'Admin Name',
      email: 'admin@test.local',
    },
    {
      userId: 'member-1',
      role: 'member',
      isOwner: false,
      isViewer: false,
      joinedAt: null,
      displayName: null,
      email: 'riley@test.local',
    },
  ],
};

const INVITED_TEAM: TeamDetail = {
  ...TEAM,
  pendingInvites: [
    {
      userId: 'invitee-1',
      role: 'member',
      email: 'invitee@test.local',
      displayName: null,
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.authedGet.mockResolvedValue({
    ok: true,
    status: 200,
    data: { incoming: [], sent: [] },
  });
});

describe('TeamDetailView', () => {
  it('shows the team, seats and member roles', () => {
    render(<TeamDetailView team={TEAM} />);

    expect(screen.getByRole('heading', { name: 'Crew' })).toBeTruthy();
    expect(screen.getByText('You are an admin. 3 of 5 seats used.')).toBeTruthy();
    // The member row and the task-offer picker both name each person.
    expect(screen.getAllByText('Owner Name').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Admin Name').length).toBeGreaterThan(0);
    // Role labels only: the invite form also has Member and Admin options.
    const roles = screen
      .getAllByText(/^(Admin|Member)$/)
      .filter((node) => node.className === 'team-member-role');
    expect(roles.map((node) => node.textContent)).toEqual(['Admin', 'Member']);
  });

  it('marks the viewer and falls back to email', () => {
    render(<TeamDetailView team={TEAM} />);

    const you = screen.getByText('You');
    expect(you).toBeTruthy();
    // The member row and the task-offer picker both name this person.
    expect(screen.getAllByText('riley@test.local').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Owner')).toHaveLength(1);
  });

  it('changes a member role and passes the fresh team back', async () => {
    const onChange = vi.fn();
    mocks.authedSend.mockResolvedValue({
      ok: true,
      status: 200,
      data: { team: TEAM },
    });
    render(<TeamDetailView team={TEAM} onChange={onChange} />);

    fireEvent.click(
      screen.getByRole('button', { name: 'Make admin riley@test.local' })
    );

    await waitFor(() =>
      expect(mocks.authedSend).toHaveBeenCalledWith(
        '/api/teams/team-1/members/member-1',
        'PATCH',
        { role: 'admin' }
      )
    );
    const status = await screen.findByRole('status');
    expect(status.textContent).toBe('Role updated.');
    expect(onChange).toHaveBeenCalledWith(TEAM);
  });

  it('asks before removing a member', async () => {
    mocks.authedSend.mockResolvedValue({
      ok: true,
      status: 200,
      data: { team: TEAM },
    });
    render(<TeamDetailView team={TEAM} onChange={vi.fn()} />);

    fireEvent.click(
      screen.getByRole('button', { name: 'Remove riley@test.local' })
    );
    expect(mocks.authedSend).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole('button', { name: 'Confirm remove riley@test.local' })
    );

    await waitFor(() =>
      expect(mocks.authedSend).toHaveBeenCalledWith(
        '/api/teams/team-1/members/member-1',
        'DELETE',
        undefined
      )
    );
    const status = await screen.findByRole('status');
    expect(status.textContent).toBe('Member removed.');
  });

  it('lists pending invites to a manager and resends one', async () => {
    mocks.authedSend.mockResolvedValue({
      ok: true,
      status: 200,
      data: { emailSent: true },
    });
    render(<TeamDetailView team={INVITED_TEAM} onChange={vi.fn()} />);

    expect(screen.getByText('Pending invites')).toBeTruthy();
    expect(screen.getAllByText('invitee@test.local').length).toBeGreaterThan(0);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Resend invite to invitee@test.local',
      })
    );

    await waitFor(() =>
      expect(mocks.authedSend).toHaveBeenCalledWith(
        '/api/teams/team-1/invites/invitee-1',
        'POST',
        {}
      )
    );
    const status = await screen.findByRole('status');
    expect(status.textContent).toBe('Invite sent again.');
  });

  it('invites a person and adds the pending invite', async () => {
    const onChange = vi.fn();
    mocks.authedSend.mockResolvedValue({
      ok: true,
      status: 201,
      data: {
        member: { userId: 'invitee-2', role: 'admin', status: 'invited' },
      },
    });
    render(<TeamDetailView team={TEAM} onChange={onChange} />);

    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'new@test.local' },
    });
    fireEvent.change(screen.getByLabelText('Role'), {
      target: { value: 'admin' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send invite' }));

    await waitFor(() =>
      expect(mocks.authedSend).toHaveBeenCalledWith(
        '/api/teams/team-1/members',
        'POST',
        { email: 'new@test.local', role: 'admin' }
      )
    );
    expect(onChange).toHaveBeenCalledWith({
      ...TEAM,
      pendingInvites: [
        {
          userId: 'invitee-2',
          role: 'admin',
          email: 'new@test.local',
          displayName: null,
        },
      ],
    });
    const status = await screen.findByRole('status');
    expect(status.textContent).toBe('Invite sent to new@test.local.');
  });

  it('shows the invite error and keeps the person out of the list', async () => {
    const onChange = vi.fn();
    mocks.authedSend.mockResolvedValue({
      ok: false,
      status: 404,
      data: { error: 'No Dokkit account uses that email.' },
    });
    render(<TeamDetailView team={TEAM} onChange={onChange} />);

    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'nobody@test.local' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send invite' }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('No Dokkit account uses that email.');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('hides the invite form when every seat is in use', () => {
    render(
      <TeamDetailView team={{ ...TEAM, activeSeats: 5, seatLimit: 5 }} />
    );

    expect(screen.queryByLabelText('Email')).toBeNull();
  });

  it('asks before cancelling an invite', async () => {
    const onChange = vi.fn();
    mocks.authedSend.mockResolvedValue({
      ok: true,
      status: 200,
      data: { invites: [] },
    });
    render(<TeamDetailView team={INVITED_TEAM} onChange={onChange} />);

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Cancel invite to invitee@test.local',
      })
    );
    expect(mocks.authedSend).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Confirm cancel invite to invitee@test.local',
      })
    );

    await waitFor(() => expect(mocks.authedSend).toHaveBeenCalled());
    const [url, method] = mocks.authedSend.mock.calls[0];
    expect(url).toBe('/api/teams/team-1/invites/invitee-1');
    expect(method).toBe('DELETE');
    expect(onChange).toHaveBeenCalledWith({
      ...INVITED_TEAM,
      pendingInvites: [],
    });
    const status = await screen.findByRole('status');
    expect(status.textContent).toBe('Invite cancelled.');
  });

  it('marks a team with every seat in use', () => {
    render(
      <TeamDetailView team={{ ...TEAM, activeSeats: 5, seatLimit: 5 }} />
    );

    expect(
      screen.getByText('All seats are in use. Remove a member to free one.')
    ).toBeTruthy();
  });

  it('shows recent team activity', () => {
    const withActivity: TeamDetail = {
      ...TEAM,
      activity: [
        {
          id: 'activity-1',
          action: 'member_invited',
          role: 'member',
          actorId: 'owner-1',
          actorName: 'Owner Name',
          actorEmail: 'owner@test.local',
          targetId: 'invitee-1',
          targetName: null,
          targetEmail: 'riley@test.local',
          createdAt: '2026-12-12T09:00:00.000Z',
        },
      ],
    };
    render(<TeamDetailView team={withActivity} />);

    expect(
      screen.getByText('Owner Name invited riley@test.local as a member.')
    ).toBeTruthy();
    expect(screen.getByText('Dec 12, 2026')).toBeTruthy();
  });

  it('hides pending invites from a plain member', () => {
    const plain: TeamDetail = {
      ...TEAM,
      viewerRole: 'member',
      canManageMembers: false,
      members: TEAM.members.map((member) =>
        member.userId === 'member-1'
          ? { ...member, isViewer: true }
          : member
      ),
    };
    render(<TeamDetailView team={plain} />);

    expect(screen.queryByText('Pending invites')).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Make admin riley@test.local' })
    ).toBeNull();
  });

  it('shows the service error and keeps the member', async () => {
    const onChange = vi.fn();
    mocks.authedSend.mockResolvedValue({
      ok: false,
      status: 403,
      data: { error: 'Only the owner can manage an admin.' },
    });
    render(<TeamDetailView team={TEAM} onChange={onChange} />);

    fireEvent.click(
      screen.getByRole('button', { name: 'Make admin riley@test.local' })
    );

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Only the owner can manage an admin.');
    expect(onChange).not.toHaveBeenCalled();
  });
});
