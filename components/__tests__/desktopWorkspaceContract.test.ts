import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('desktop workspace foundation', () => {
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
