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
  });
});
