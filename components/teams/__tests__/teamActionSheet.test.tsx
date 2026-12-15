// @vitest-environment happy-dom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  authedGet: vi.fn(),
  authedSend: vi.fn(),
}));

vi.mock('@/lib/authedFetch', () => ({
  authedGet: mocks.authedGet,
  authedSend: mocks.authedSend,
}));
vi.mock('@/components/teams/TeamNavProvider', () => ({
  useTeamsNav: () => ({
    teams: [{ teamId: 'team-1', teamName: 'Crew', role: 'owner' }],
    managedTeams: [{ teamId: 'team-1', teamName: 'Crew', role: 'owner' }],
    hasTeam: true,
    ready: true,
    refresh: async () => {},
  }),
}));

import TeamActionSheet from '@/components/teams/TeamActionSheet';

const MEMBER = '44444444-4444-4444-8444-444444444444';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.authedGet.mockResolvedValue({
    ok: true,
    status: 200,
    data: {
      team: {
        id: 'team-1',
        name: 'Crew',
        members: [
          {
            userId: '22222222-2222-4222-8222-222222222222',
            role: 'admin',
            isOwner: true,
            isViewer: true,
            joinedAt: null,
            email: 'owner@example.com',
            displayName: 'Owner',
          },
          {
            userId: MEMBER,
            role: 'member',
            isOwner: false,
            isViewer: false,
            joinedAt: null,
            email: 'sam@example.com',
            displayName: 'Sam',
          },
        ],
      },
    },
  });
  mocks.authedSend.mockResolvedValue({ ok: true, status: 201, data: { assignment: {} } });
});

describe('TeamActionSheet', () => {
  it('gives a job to a teammate through the team work route', async () => {
    render(
      <TeamActionSheet
        item={{ kind: 'job', id: 'job-1', title: 'Riverside roof' }}
        onClose={() => {}}
      />
    );
    expect(await screen.findByText('Give job to a teammate')).toBeTruthy();
    const select = screen.getByLabelText('Teammate');
    await waitFor(() => expect(select.querySelectorAll('option').length).toBe(2));
    fireEvent.change(select, { target: { value: MEMBER } });
    fireEvent.click(screen.getByRole('button', { name: 'Give job' }));
    await waitFor(() =>
      expect(mocks.authedSend).toHaveBeenCalledWith('/api/teams/team-1/work', 'POST', {
        kind: 'job',
        targetUserId: MEMBER,
        itemId: 'job-1',
      })
    );
    expect(
      await screen.findByText('Job given to Sam. It shows in their Jobs screen.')
    ).toBeTruthy();
  });

  it('sends a task as an offer with its id and takes it off the owner plate at once', async () => {
    const onPushed = vi.fn();
    window.addEventListener('dokkit:team-task-pushed', onPushed);
    render(
      <TeamActionSheet
        item={{ kind: 'task', id: 'task-1', title: 'Order tiles', estimateMins: 20 }}
        onClose={() => {}}
      />
    );
    const select = await screen.findByLabelText('Teammate');
    await waitFor(() => expect(select.querySelectorAll('option').length).toBe(2));
    fireEvent.change(select, { target: { value: MEMBER } });
    fireEvent.click(screen.getByRole('button', { name: 'Send task' }));
    await waitFor(() =>
      expect(mocks.authedSend).toHaveBeenCalledWith('/api/teams/team-1/offers', 'POST', {
        targetUserId: MEMBER,
        title: 'Order tiles',
        notes: undefined,
        suggestedMins: 20,
        taskId: 'task-1',
      })
    );
    expect(
      await screen.findByText(
        'Task sent to Sam. It is in their Today now and has left your plate.'
      )
    ).toBeTruthy();
    expect(onPushed).toHaveBeenCalledTimes(1);
    expect((onPushed.mock.calls[0][0] as CustomEvent).detail).toEqual({
      taskId: 'task-1',
    });
    window.removeEventListener('dokkit:team-task-pushed', onPushed);
  });
});
