import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('Instrument shell C0 contract', () => {
  it('keeps the four stable destinations in product order', () => {
    const nav = read('components/SurfaceNav.tsx');
    const order = [
      "key: 'today', label: 'Today', path: '/'",
      "key: 'jobs', label: 'Jobs', path: '/jobs', pro: true",
      "key: 'meetings', label: 'Meetings', path: '/meetings', pro: true",
      "key: 'travel', label: 'Travel', path: '/travel', pro: true",
    ];
    let previous = -1;
    for (const item of order) {
      const index = nav.indexOf(item);
      expect(index).toBeGreaterThan(previous);
      previous = index;
    }
    expect(nav).toContain("aria-current={isCurrent ? 'page' : undefined}");
  });

  it('keeps SurfaceNav routing and Pro billing redirects as the behaviour owner', () => {
    const nav = read('components/SurfaceNav.tsx');
    const dock = read('components/instrument/SystemDock.tsx');
    expect(nav).toContain('if (pro && !isPro)');
    expect(nav).toContain('/account/billing?feature=${feature}');
    expect(nav).toContain("key === 'jobs' ? 'jobs' : key === 'meetings' ? 'meetings' : 'travel'");
    expect(nav).toContain('recordSurfaceVisitQuiet(active)');
    expect(dock).toContain('useSurfaceNavController(activeKey)');
  });

  it('mounts the shell and keeps the permanent phone dock behind the authenticated boundary', () => {
    const chrome = read('components/AppChrome.tsx');
    expect(chrome).toContain('<AppShell');
    expect(chrome).toContain('const hasMobileDock = Boolean(session?.user?.id);');
    expect(chrome).toContain('isAdminRoute && isDesktop');
    expect(chrome).toContain('<SystemDock');
  });

  it('loads only the five foundation files and assigns one navigation skin', () => {
    const layout = read('app/layout.tsx');
    const imports = [...layout.matchAll(/import\s+['"]([^'"]+\.css)['"]/g)].map((match) => match[1]);
    expect(imports).toEqual([
      './tokens.css',
      './reset/base.css',
      './shell.css',
      './components.css',
      './surfaces.css',
    ]);
    const shell = read('app/shell.css');
    expect(shell).toContain('.ins-system-dock');
    expect(shell).toContain('.desk-shell');
    expect(shell).toContain('.experience-primary-nav {');
    expect(shell).toContain('display: none;');
    expect(shell).not.toContain('!important');
    expect(shell).toContain('env(safe-area-inset-bottom');
  });
});
