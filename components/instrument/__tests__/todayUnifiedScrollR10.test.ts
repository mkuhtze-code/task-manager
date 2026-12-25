import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('R10 Today unified scroll composition', () => {
  it('places the mobile Today instrument in the same workspace as day content', () => {
    const chrome = read('components/AppChrome.tsx');
    expect(chrome).toContain("data-today-unified-scroll={pathname === '/' ? 'true' : undefined}");
    expect(chrome).toContain("pathname === '/' && session?.user?.id && headerProps");
    expect(chrome).toContain('today-unified-scroll__header');
    expect(chrome).toContain('<TodayHeader {...headerProps} />');
    expect(chrome).not.toContain('<TodayInstrument');
    expect(chrome).not.toContain('today-redesign-mobile__quick-actions');
    // The shell no longer adds a per-page tools row above other surfaces;
    // every surface starts with its own instrument in the scroller.
    expect(chrome).not.toContain('instrument-shell__global-tools');
  });

  it('uses one vertical scroller for the Today instrument and task content', () => {
    const css = read('app/shell.css');
    expect(css).toContain('.experience-mobile-frame__workspace[data-today-unified-scroll="true"]');
    expect(css).toContain('display: block;');
    expect(css).toContain('overflow-y: auto;');
    expect(css).toContain('overscroll-behavior-y: contain;');
    expect(css).toContain('padding: 0 var(--space-4) calc(92px + env(safe-area-inset-bottom, 0px));');
  });
});
