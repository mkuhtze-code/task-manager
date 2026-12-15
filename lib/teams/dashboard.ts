/**
 * Team home read model.
 *
 * The caller gets one of three views:
 * - none: no active team, so there is no Teams tab.
 * - dashboard: the caller owns or administers at least one team.
 * - member: the caller only belongs to teams, so they see their own work.
 *
 * Today never calls this. The Teams tab loads it only when opened.
 */

import type { ActiveTeam, TeamDetail, TeamMemberDetail } from './readModel';
import {
  getTeamDetail,
  listActiveTeams,
  type TeamServiceResult,
} from './service';
import type { TeamStore } from './store';
import {
  listTeamOffersBoard,
  type TaskOfferStore,
  type TaskOfferView,
} from './taskOffers';
import {
  listTeamWorkBoard,
  type WorkAssignmentView,
  type WorkStore,
} from './workAssignments';
import {
  listWorkReports,
  type WorkReportStore,
  type WorkReportView,
} from './workReports';

export interface TeamBoard {
  teamId: string;
  teamName: string;
  viewerRole: TeamDetail['viewerRole'];
  canManage: boolean;
  members: TeamMemberDetail[];
  work: WorkAssignmentView[];
  offers: TaskOfferView[];
  reports: WorkReportView[];
}

export interface MemberAssignment extends WorkAssignmentView {
  teamId: string;
  teamName: string;
}

export interface MemberOffer extends TaskOfferView {
  teamId: string;
  teamName: string;
}

export interface MemberReport extends WorkReportView {
  teamName: string;
}

export interface MemberTeamWork {
  assignments: MemberAssignment[];
  offers: MemberOffer[];
  reports: MemberReport[];
}

export type TeamHomeMode = 'none' | 'dashboard' | 'member';

export interface TeamHome {
  mode: TeamHomeMode;
  teams: ActiveTeam[];
  boards: TeamBoard[];
  myWork: MemberTeamWork | null;
}

export interface TeamHomeDeps {
  teamStore: TeamStore;
  workStore: WorkStore;
  offerStore: TaskOfferStore;
  reportStore: WorkReportStore;
}

function byManagerRole(team: ActiveTeam): boolean {
  return team.role === 'owner' || team.role === 'admin';
}

export async function buildTeamHome(
  deps: TeamHomeDeps,
  userId: string
): Promise<TeamServiceResult<TeamHome>> {
  const teams = await listActiveTeams(deps.teamStore, userId);
  if (teams.length === 0) {
    return { ok: true, value: { mode: 'none', teams: [], boards: [], myWork: null } };
  }

  const managed = teams.filter(byManagerRole);
  if (managed.length > 0) {
    const boards: TeamBoard[] = [];
    for (const team of managed) {
      const [detail, work, offers, reports] = await Promise.all([
        getTeamDetail(deps.teamStore, userId, team.teamId),
        listTeamWorkBoard(deps.workStore, { userId, teamId: team.teamId }),
        listTeamOffersBoard(deps.offerStore, { userId, teamId: team.teamId }),
        listWorkReports(deps.reportStore, { userId, teamId: team.teamId }),
      ]);
      if (!work.ok) return work;
      if (!offers.ok) return offers;
      if (!reports.ok) return reports;
      if (!detail) continue;
      boards.push({
        teamId: team.teamId,
        teamName: team.teamName,
        viewerRole: detail.viewerRole,
        canManage: detail.viewerRole === 'owner' || detail.viewerRole === 'admin',
        members: detail.members,
        work: work.value.all,
        offers: offers.value.all,
        reports: reports.value.reports,
      });
    }
    return {
      ok: true,
      value: { mode: 'dashboard', teams, boards, myWork: null },
    };
  }

  const myWork: MemberTeamWork = { assignments: [], offers: [], reports: [] };
  for (const team of teams) {
    const [work, offers, reports] = await Promise.all([
      listTeamWorkBoard(deps.workStore, { userId, teamId: team.teamId }),
      listTeamOffersBoard(deps.offerStore, { userId, teamId: team.teamId }),
      listWorkReports(deps.reportStore, { userId, teamId: team.teamId }),
    ]);
    if (!work.ok) return work;
    if (!offers.ok) return offers;
    if (!reports.ok) return reports;
    for (const row of work.value.incoming) {
      myWork.assignments.push({ ...row, teamId: team.teamId, teamName: team.teamName });
    }
    for (const row of offers.value.incoming) {
      myWork.offers.push({ ...row, teamId: team.teamId, teamName: team.teamName });
    }
    for (const row of reports.value.reports) {
      myWork.reports.push({ ...row, teamName: team.teamName });
    }
  }
  const byNewest = (a: { createdAt: string }, b: { createdAt: string }) =>
    b.createdAt.localeCompare(a.createdAt);
  myWork.reports.sort(byNewest);
  return { ok: true, value: { mode: 'member', teams, boards: [], myWork } };
}
