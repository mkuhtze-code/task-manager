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
vi.mock('@/lib/auth/AuthContext', () => ({
  useAuth: () => ({ session: { user: { id: '44444444-4444-4444-8444-444444444444' } } }),
}));
vi.mock('@/lib/supabaseClient', () => ({
  supabase: { storage: { from: () => ({ upload: vi.fn() }) } },
}));

import TeamHomeView from '@/components/teams/TeamHomeView';

const TEAM_ID = '11111111-1111-4111-8111-111111111111';
const ASSIGNMENT_ID = '66666666-6666-4666-8666-666666666666';

const DASHBOARD_HOME = {
  mode: 'dashboard',
  teams: [{ teamId: TEAM_ID, teamName: 'Crew', role: 'owner' }],
  boards: [
    {
      teamId: TEAM_ID,
      teamName: 'Crew',
      viewerRole: 'owner',
      canManage: true,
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
          userId: '44444444-4444-4444-8444-444444444444',
          role: 'member',
          isOwner: false,
          isViewer: false,
          joinedAt: null,
          email: 'sam@example.com',
          displayName: 'Sam',
        },
      ],
      work: [
        {
          id: ASSIGNMENT_ID,
          kind: 'job',
          title: 'Riverside roof',
          status: 'open',
          statusLabel: 'Open',
          createdAt: '2026-12-15T09:00:00.000Z',
          createdById: '22222222-2222-4222-8222-222222222222',
          createdByName: 'Owner',
          targetUserId: '44444444-4444-4444-8444-444444444444',
          targetName: 'Sam',
          progress: { total: 2, done: 1 },
          scheduledDate: '2026-12-20',
          startsAt: null,
          resultId: null,
        },
      ],
      offers: [
        {
          id: 'offer-waiting',
          title: 'Order tiles',
          notes: null,
          suggestedMins: 20,
          status: 'pending',
          createdAt: '2026-12-15T09:10:00.000Z',
          createdById: '22222222-2222-4222-8222-222222222222',
          createdByName: 'Owner',
          targetUserId: '44444444-4444-4444-8444-444444444444',
          targetName: 'Sam',
          statusLabel: 'Waiting',
          taskId: 'task-offer-waiting',
        },
        {
          id: 'offer-accepted',
          title: 'Call the plumber',
          notes: null,
          suggestedMins: 10,
          status: 'accepted',
          createdAt: '2026-12-15T09:05:00.000Z',
          createdById: '22222222-2222-4222-8222-222222222222',
          createdByName: 'Owner',
          targetUserId: '44444444-4444-4444-8444-444444444444',
          targetName: 'Sam',
          statusLabel: 'Accepted',
          taskId: 'task-offer-accepted',
        },
      ],
      reports: [
        {
          id: 'report-1',
          teamId: TEAM_ID,
          assignmentId: ASSIGNMENT_ID,
          assignmentTitle: 'Riverside roof',
          assignmentKind: 'job',
          targetUserId: '44444444-4444-4444-8444-444444444444',
          reporterId: '44444444-4444-4444-8444-444444444444',
          reporterName: 'Sam',
          status: 'on_track',
          statusLabel: 'On track',
          note: 'Scaffold is up.',
          photoUrl: null,
          createdAt: '2026-12-15T10:00:00.000Z',
        },
      ],
    },
  ],
  myWork: null,
};

const MEMBER_HOME = {
  mode: 'member',
  teams: [{ teamId: TEAM_ID, teamName: 'Crew', role: 'member' }],
  boards: [],
  myWork: {
    assignments: [
      {
        id: ASSIGNMENT_ID,
        teamId: TEAM_ID,
        teamName: 'Crew',
        kind: 'job',
        title: 'Riverside roof',
        status: 'open',
        statusLabel: 'Open',
        createdAt: '2026-12-15T09:00:00.000Z',
        createdById: '22222222-2222-4222-8222-222222222222',
        createdByName: 'Owner',
        targetUserId: '44444444-4444-4444-8444-444444444444',
        targetName: 'Sam',
        progress: { total: 2, done: 0 },
        scheduledDate: '2026-12-20',
        startsAt: null,
        resultId: '77777777-7777-4777-8777-777777777777',
      },
    ],
    offers: [],
    reports: [],
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.authedGet.mockResolvedValue({ ok: true, status: 200, data: DASHBOARD_HOME });
  mocks.authedSend.mockResolvedValue({
    ok: true,
    status: 201,
    data: {
      report: {
        id: 'report-2',
        teamId: TEAM_ID,
        assignmentId: ASSIGNMENT_ID,
        assignmentTitle: 'Riverside roof',
        assignmentKind: 'job',
        targetUserId: '44444444-4444-4444-8444-444444444444',
        reporterId: '44444444-4444-4444-8444-444444444444',
        reporterName: 'Sam',
        status: 'done',
        statusLabel: 'Done',
        note: 'All finished.',
        photoUrl: null,
        createdAt: '2026-12-15T11:00:00.000Z',
      },
    },
  });
});

describe('TeamHomeView', () => {
  it('shows the owner dashboard: team work, who, due and reports', async () => {
    render(<TeamHomeView />);
    expect(await screen.findByRole('heading', { name: 'Crew' })).toBeTruthy();
    expect(screen.getByText('Team dashboard')).toBeTruthy();
    expect(screen.getByText('What the team is on')).toBeTruthy();
    expect(screen.getByText('Who is on what')).toBeTruthy();
    expect(screen.getByText('What is due')).toBeTruthy();
    expect(screen.getByText('What has come back')).toBeTruthy();
    expect(screen.getAllByText('Riverside roof').length).toBeGreaterThan(0);
    expect(screen.getByText('Scaffold is up.')).toBeTruthy();
    expect(screen.getByText(/Job for Sam · Due .*20 Dec/)).toBeTruthy();
    expect(screen.getByText('Order tiles')).toBeTruthy();
    expect(screen.getByText(/Waiting for accept in Today/)).toBeTruthy();
    expect(screen.getByText('Call the plumber')).toBeTruthy();
    expect(screen.getByText('Accepted')).toBeTruthy();
    expect(screen.getByText('Waiting')).toBeTruthy();
    expect(screen.getByText(/Task: Call the plumber \(Accepted\)/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Setup and invites' }).getAttribute('href')).toBe(
      `/teams/${TEAM_ID}`
    );
  });

  it('shows a member only their own team work, with Mark done and Report back', async () => {
    mocks.authedGet.mockResolvedValue({ ok: true, status: 200, data: MEMBER_HOME });
    render(<TeamHomeView />);
    expect(await screen.findByText('Your team work')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Crew' })).toBeTruthy();
    expect(screen.getByText('Jobs and meetings for you')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open in Jobs' }).getAttribute('href')).toBe(
      '/jobs/77777777-7777-4777-8777-777777777777'
    );
    expect(screen.getByRole('button', { name: 'Mark done' })).toBeTruthy();
    expect(screen.queryByText('What the team is on')).toBeNull();
  });

  it('sends a member report with a status and note', async () => {
    mocks.authedGet.mockResolvedValue({ ok: true, status: 200, data: MEMBER_HOME });
    render(<TeamHomeView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Report back' }));
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'blocked' } });
    fireEvent.change(screen.getByLabelText('Note'), {
      target: { value: 'Waiting for tiles.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send report' }));
    await waitFor(() =>
      expect(mocks.authedSend).toHaveBeenCalledWith(
        `/api/teams/${TEAM_ID}/work/${ASSIGNMENT_ID}/reports`,
        'POST',
        { status: 'blocked', note: 'Waiting for tiles.', photoPath: null }
      )
    );
    expect(await screen.findByText('Report sent. The team dashboard has it.')).toBeTruthy();
  });

  it('marks the member work done through the reports route', async () => {
    mocks.authedGet.mockResolvedValue({ ok: true, status: 200, data: MEMBER_HOME });
    render(<TeamHomeView />);
    fireEvent.click(await screen.findByRole('button', { name: 'Mark done' }));
    await waitFor(() =>
      expect(mocks.authedSend).toHaveBeenCalledWith(
        `/api/teams/${TEAM_ID}/work/${ASSIGNMENT_ID}/reports`,
        'POST',
        { status: 'done', note: '', photoPath: null }
      )
    );
  });

  it('shows no team screen when there is no team', async () => {
    mocks.authedGet.mockResolvedValue({
      ok: true,
      status: 200,
      data: { mode: 'none', teams: [], boards: [], myWork: null },
    });
    render(<TeamHomeView />);
    expect(await screen.findByText('No team yet')).toBeTruthy();
    expect(screen.getByText(/The Teams tab stays hidden/)).toBeTruthy();
  });
});
