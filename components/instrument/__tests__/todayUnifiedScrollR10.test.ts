import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('R10 Today unified scroll composition', () => {
  it('places the mobile Today instrument in the same workspace as day content', () => {
    const chrome = read('components/AppChrome.tsx');
    expect(chrome).toContain("data-today-unified-scroll={pathname === '/' ? 'true' : undefined}");
    expect(chrome).toContain('pathname === \'/\' && session?.user?.id && headerProps');
    expect(chrome).toContain('today-unified-scroll__header');
    expect(chrome).toContain('pathname !== \'/\' ?');
  });

  it('uses one vertical scroller for the Today instrument and task content', () => {
    const css = read('app/instrument-shell.css');
    expect(css).toContain('[data-instrument-shell][data-lens="today"] > .instrument-shell__header');
    expect(css).toContain('display: none;');
    expect(css).toContain('[data-instrument-shell][data-lens="today"] > .instrument-shell__body');
    expect(css).toContain('overflow-y: auto;');
    expect(css).toContain('[data-today-unified-scroll="true"]');
    expect(css).toContain('overscroll-behavior: auto;');
  });
});
