import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('desktop workspace foundation', () => {
  it('provides a global keyboard-accessible quick navigation launcher', () => {
    const launcher = readFileSync('components/DesktopQuickSwitcher.tsx', 'utf8');
    const sidebar = readFileSync('components/DesktopSidebar.tsx', 'utf8');
    const css = readFileSync('app/shell.css', 'utf8');
    expect(sidebar).toContain('<DesktopQuickSwitcher />');
    expect(launcher).toContain("event.key.toLowerCase() === 'k'");
    expect(launcher).toContain('event.metaKey || event.ctrlKey');
    expect(launcher).toContain("event.key === 'ArrowDown'");
    expect(launcher).toContain("event.key === 'ArrowUp'");
    expect(launcher).toContain("event.key === 'Enter'");
    expect(launcher).toContain("event.key === 'Escape'");
    expect(launcher).toContain('aria-modal="true"');
    expect(launcher).toContain('Today');
    expect(launcher).toContain('Travel');
    expect(css).toContain('.desk-quick-switcher__dialog');
  });

  it('defines the three optional workspace regions without owning domain data', () => {
    const component = readFileSync('components/DesktopWorkspace.tsx', 'utf8');
    expect(component).toContain("export type DesktopWorkspaceSurface = 'jobs' | 'meetings' | 'travel'");
    expect(component).toContain('desk-workspace__navigator');
    expect(component).toContain('desk-workspace__main');
    expect(component).toContain('desk-workspace__inspector');
    expect(component).toContain('navigator?: ReactNode');
    expect(component).toContain('inspector?: ReactNode');
    expect(component).toContain('DesktopWorkspaceSlot');
    expect(component).toContain('DesktopWorkspaceRegionContext');
  });

  it('defines responsive desktop breakpoints and leaves mobile composition alone', () => {
    const css = readFileSync('app/shell.css', 'utf8');
    expect(css).toContain('.desk-workspace[data-has-navigator="true"][data-has-inspector="true"]');
    expect(css).toContain('@media (min-width: 1100px) and (max-width: 1439px)');
    expect(css).toContain('@media (min-width: 768px) and (max-width: 1099px)');
    expect(css).toContain('@media (max-width: 767px)');
  });

  it('mounts the shared frame only in the desktop Jobs, Meetings and Travel shell', () => {
    const chrome = readFileSync('components/AppChrome.tsx', 'utf8');
    expect(chrome).toContain('DesktopWorkspace');
    expect(chrome).toContain("pathname.startsWith('/jobs')");
    expect(chrome).toContain("pathname.startsWith('/meetings')");
    expect(chrome).toContain("pathname.startsWith('/travel')");
    expect(chrome).toContain("pathname === '/'");
    const jobDetail = readFileSync('app/jobs/[jobId]/page.tsx', 'utf8');
    expect(jobDetail).toContain('region="navigator"');
    expect(jobDetail).toContain('region="inspector"');
    expect(jobDetail).toContain('desk-job-navigator__register');
    expect(jobDetail).toContain('desk-job-inspector__meetings');
    expect(jobDetail).toContain("(!isDesktop && mobileTab === 'more')");
    expect(jobDetail).toContain("desktopInspectorTab === 'evidence'");
    expect(jobDetail).toContain("desktopInspectorTab === 'connections'");
    expect(jobDetail).toContain("desktopInspectorTab === 'drive'");
    expect(jobDetail).toContain('<JobDrivePanel jobId={jobId} />');
    expect(jobDetail).toContain("!isDesktop && mobileTab === 'evidence'");
    const meetings = readFileSync('app/meetings/page.tsx', 'utf8');
    expect(meetings).toContain('desk-meetings-register');
    expect(meetings).toContain('desk-meetings-overview');
    expect(meetings).toContain('region="navigator"');
    expect(meetings).toContain('region="inspector"');
    expect(meetings).toContain('registerMeetings');
    const meetingDetail = readFileSync('app/meetings/[meetingId]/page.tsx', 'utf8');
    expect(meetingDetail).toContain('desk-meeting-navigator');
    expect(meetingDetail).toContain('desk-meeting-inspector');
    expect(meetingDetail).toContain("desktopInspectorTab === 'people'");
    expect(meetingDetail).toContain("desktopInspectorTab === 'outcomes'");
    const travel = readFileSync('app/travel/page.tsx', 'utf8');
    expect(travel).toContain('desk-travel-register');
    expect(travel).toContain('desk-travel-overview');
    expect(travel).toContain('region="navigator"');
    expect(travel).toContain('region="inspector"');
    expect(travel).toContain('sections.flatMap');
    const tripDetail = readFileSync('app/travel/[tripId]/page.tsx', 'utf8');
    expect(tripDetail).toContain('desk-trip-navigator');
    expect(tripDetail).toContain('desk-trip-inspector');
    expect(tripDetail).toContain('Trip day navigator');
    expect(tripDetail).toContain('Movement evidence');
    expect(tripDetail).toContain('setOpenActivityId(activity.id)');
    expect(tripDetail).not.toContain('desk-trip-detail');
    const travelCss = readFileSync('app/travel/travel.css', 'utf8');
    expect(travelCss).not.toContain('.app-shell.desk-trip-detail');
    expect(readFileSync('app/shell.css', 'utf8')).toContain('.desk-trip-inspector__metrics');

    const portfolio = readFileSync('app/jobs/page.tsx', 'utf8');
    expect(portfolio).toContain('desk-jobs-register');
    expect(portfolio).toContain('desk-jobs-overview');
    expect(portfolio).toContain('region="navigator"');
    expect(portfolio).toContain('region="inspector"');
    const drivePanel = readFileSync('components/jobs/JobDrivePanel.tsx', 'utf8');
    expect(drivePanel).toContain('Link existing Drive folder');
    expect(drivePanel).toContain('drive.google.com/drive/folders/');
    const driveApi = readFileSync('app/api/jobs/[jobId]/drive-link/route.ts', 'utf8');
    expect(driveApi).toContain('verifyUser(request)');
    expect(driveApi).toContain("folder.mimeType !== 'application/vnd.google-apps.folder'");
    expect(driveApi).toContain('driveFolderRetained: true');
    const driveSettings = readFileSync('components/GoogleDriveWorkspaceSettings.tsx', 'utf8');
    expect(driveSettings).toContain('drive-layout-editor');
    expect(driveSettings).toContain('drive-rule-builder');
    expect(driveSettings).not.toContain('drive-template-json');
    expect(driveSettings).not.toContain('drive-rule-criteria');
  });
});
