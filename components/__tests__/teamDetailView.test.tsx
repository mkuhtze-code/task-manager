// @vitest-environment happy-dom
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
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
      email: 'member@test.local',
    },
  ],
};

describe('TeamDetailView', () => {
  it('shows the team, seats and member roles', () => {
    render(<TeamDetailView team={TEAM} />);

    expect(screen.getByRole('heading', { name: 'Crew' })).toBeTruthy();
    expect(screen.getByText('You are an admin. 3 active seats.')).toBeTruthy();
    expect(screen.getByText('Owner Name')).toBeTruthy();
    expect(screen.getByText('Admin Name')).toBeTruthy();
    expect(screen.getByText('Member')).toBeTruthy();
    expect(screen.getAllByText('Admin')).toHaveLength(1);
  });

  it('marks the viewer and falls back to email', () => {
    render(<TeamDetailView team={TEAM} />);

    const you = screen.getByText('You');
    expect(you).toBeTruthy();
    expect(screen.getByText('member@test.local')).toBeTruthy();
    expect(screen.getAllByText('Owner')).toHaveLength(1);
  });
});
