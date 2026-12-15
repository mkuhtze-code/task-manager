import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function read(path: string): string {
  return readFileSync(path, 'utf8');
}

describe('Dokkit Teams source contracts', () => {
  it('adds a reports table without changing rules on existing team tables', () => {
    const sql = read('supabase/migrations/20261220120000_team_work_reports.sql');
    expect(sql).toMatch(/create table if not exists public\.team_work_reports/i);
    expect(sql).toMatch(/status in \('on_track', 'blocked', 'done'\)/i);
    expect(sql).toMatch(/alter table public\.team_work_reports enable row level security/i);
    expect(sql).toMatch(/reporter_id = auth\.uid\(\)/i);
    expect(sql).toMatch(/public\.is_team_admin\(a\.team_id\)/i);
    expect(sql).not.toMatch(/alter table public\.(teams|team_members|task_offers|team_work_assignments)/i);
    expect(sql).not.toMatch(/drop policy[^;]*on public\.(teams|team_members|task_offers|team_work_assignments)/i);
  });

  it('keeps four phone tabs and shows Teams in the Today header only for a team member', () => {
    const nav = read('components/SurfaceNav.tsx');
    expect(nav).toMatch(/const ordered = SURFACE_NAV_ITEMS/);
    expect(nav).not.toMatch(/hasTeam/);
    expect(nav).not.toMatch(/next\.splice/);
    expect(nav).toMatch(/key: 'teams'/);
    const header = read('components/TodayHeader.tsx');
    expect(header).toMatch(/useTeamsNav\(\)/);
    expect(header).toMatch(/hasTeam/);
    expect(header).toMatch(/TEAMS_NAV_ITEM\.path/);
    expect(header).toMatch(/prefetch=\{false\}/);
    const provider = read('components/teams/TeamNavProvider.tsx');
    expect(provider).toMatch(/authedGet<\{ teams\?: ActiveTeam\[\]; error\?: string \}>\('\/api\/teams'\)/);
    expect(provider).toMatch(/requestIdleCallback/);
    expect(provider).toMatch(/hasTeam: teams\.length > 0/);
    const chrome = read('components/AppChrome.tsx');
    expect(chrome).toMatch(/pathname === '\/teams'/);
  });

  it('keeps the setup page for authority and setup only', () => {
    const detail = read('components/TeamDetailView.tsx');
    expect(detail).not.toMatch(/TaskOffersCard/);
    expect(detail).not.toMatch(/TeamWorkCard/);
    expect(detail).toMatch(/invite/);
    expect(detail).toMatch(/Make admin/);
    expect(detail).toMatch(/Remove/);
    expect(detail).toMatch(/Cancel invite/);
    expect(detail).toMatch(/setup only/i);
  });

  it('adds team actions inside existing long-press menus and item sheets', () => {
    expect(read('components/QuickActions.tsx')).toMatch(/actions/);
    expect(read('components/today/TodayPeriodBoard.tsx')).toMatch(/Send task to a teammate/);
    expect(read('components/today/TodayPeriodBoard.tsx')).toMatch(/TeamActionSheet/);
    expect(read('components/jobs/JobRow.tsx')).toMatch(/Give job to a teammate/);
    expect(read('components/MeetingObjectLink.tsx')).toMatch(/Give meeting to a teammate/);
    expect(read('components/MeetingObjectLink.tsx')).toMatch(/LongPress|LONG_PRESS_MS/);
    expect(read('app/calendar/page.tsx')).toMatch(/teamActionLabel/);
    expect(read('components/calendar/CalendarViews.tsx')).toMatch(/useLongPressItem/);
    expect(read('components/calendar/CalendarViews.tsx')).toMatch(/function MonthChip[\s\S]*?useLongPressItem/);
    expect(read('components/calendar/CalendarDetail.tsx')).toMatch(/TeamItemAction/);
    expect(read('components/TaskDetailSheet.tsx')).toMatch(/TeamItemAction/);
    expect(read('app/jobs/[jobId]/page.tsx')).toMatch(/TeamItemAction/);
    expect(read('app/meetings/[meetingId]/page.tsx')).toMatch(/TeamItemAction/);
  });

  it('reads a role-aware dashboard and keeps member writes to reports only', () => {
    const route = read('app/api/teams/dashboard/route.ts');
    expect(route).toMatch(/buildTeamHome/);
    const home = read('lib/teams/dashboard.ts');
    expect(home).toMatch(/mode: 'dashboard'/);
    expect(home).toMatch(/mode: 'member'/);
    const reports = read('app/api/teams/[teamId]/work/[assignmentId]/reports/route.ts');
    expect(reports).toMatch(/listWorkReports/);
    expect(reports).toMatch(/reportWork/);
    const service = read('lib/teams/workReports.ts');
    expect(service).toMatch(/assignment\.target_user_id !== input\.userId/);
    expect(service).toMatch(/marks the target's own copy done/);
  });
});
