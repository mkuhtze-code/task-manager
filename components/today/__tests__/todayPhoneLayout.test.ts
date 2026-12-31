import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('Today phone layout', () => {
  const dialCss = read('components/today/DayDial.css');
  const todayCss = read('app/today.css');
  const surfacesCss = read('app/surfaces.css');
  const tokens = read('app/tokens.css');
  const shellCss = read('app/shell.css');

  it('paints the day dial above the dock and the capture control', () => {
    expect(dialCss).toMatch(/\.day-dial\s*\{[^}]*z-index:\s*var\(--z-sheet\);/);
    expect(tokens).toContain('--z-sheet: 300;');
    expect(tokens).toContain('--z-nav: 120;');
  });

  it('keeps the dial card clear of the phone safe area', () => {
    expect(dialCss).toMatch(
      /\.day-dial__card\s*\{[^}]*padding:\s*16px 18px max\(24px,\s*calc\(env\(safe-area-inset-bottom,\s*0px\) \+ 12px\)\);/
    );
  });

  it('keeps the Day ring band and handle at 44px and lets vertical drags scroll them', () => {
    expect(dialCss).toMatch(/\.day-dial__hit\s*\{[^}]*stroke-width:\s*44;/);
    expect(dialCss).toMatch(/\.day-dial__hit\s*\{[^}]*touch-action:\s*pan-y;/);
    expect(dialCss).toMatch(/\.day-dial__handle\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;/);
    expect(dialCss).toMatch(/\.day-dial__handle\s*\{[^}]*touch-action:\s*pan-y;/);
    expect(dialCss).not.toMatch(/\.day-dial__card\s*\{[^}]*touch-action:\s*none;/);
    expect(dialCss).toMatch(/\.day-dial__handle:focus-visible\s*\{[^}]*outline:\s*2px solid/);
    expect(dialCss).toMatch(/\.day-dial__stat:focus-visible\s*\{[^}]*outline:\s*2px solid/);
  });

  it('uses theme-aware Day dial tokens and honours reduced motion', () => {
    expect(dialCss).toContain(':root[data-theme="dark"] .day-dial {');
    expect(dialCss).toContain('--dial-bg-1: #fffefa;');
    expect(dialCss).toContain('--dial-bg-1: #17293b;');
    expect(dialCss).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*\.day-dial__arc/);
    expect(dialCss).not.toContain('@keyframes day-dial-pulse');
  });

  it('makes the desktop Today capacity ring a visible, focusable button', () => {
    expect(dialCss).toMatch(/\.today-day-object-header__dial\s*\{[^}]*border:\s*1px solid var\(--line-strong\);/);
    expect(dialCss).toMatch(/\.today-day-object-header__dial:focus-visible\s*\{[^}]*outline:\s*2px solid/);
    expect(dialCss).toMatch(/\.today-day-object-header__dial\s*\{[^}]*width:\s*96px;[^}]*height:\s*96px;/);
  });

  it('keeps the Today readout and stats values readable on the dark card', () => {
    expect(surfacesCss).toMatch(
      /\.page-header--unified\[data-header-surface='today'\] \.page-header__readout\.today-capacity-gauge \.page-header__signal\s*\{[^}]*color:\s*#f4f7f8;/,
    );
    expect(surfacesCss).toMatch(
      /\.page-header--unified\[data-header-surface\] \.page-header__stat strong\s*\{[^}]*color:\s*#f4f7f8;/,
    );
    expect(surfacesCss).toMatch(
      /\.page-header--unified\[data-header-surface='today'\] \.page-header__readout\.today-capacity-gauge/,
    );
    expect(todayCss).not.toContain('.today-hero {');
  });

  it('keeps the full-height scroller and enough padding to clear the fixed capture control', () => {
    expect(shellCss).toMatch(
      /\.experience-mobile-frame__workspace\[data-surface-capture="true"\]\s*\{[^}]*padding-bottom:\s*calc\(154px \+ env\(safe-area-inset-bottom,\s*0px\)\);/
    );
    expect(shellCss).toMatch(/\.surface-capture-fab\s*\{[^}]*bottom:\s*calc\(71px \+ env\(safe-area-inset-bottom,\s*0px\)\);/);
    expect(shellCss).toMatch(/\.surface-capture-fab\s*\{[^}]*min-height:\s*52px;/);
    const captureWorkspaceRule =
      shellCss.match(
        /\.experience-mobile-frame\.has-surface-capture \.experience-mobile-frame__workspace\[data-surface-capture="true"\]\s*\{([^}]*)\} /
      )?.[1] ??
      shellCss.match(
        /\.experience-mobile-frame\.has-surface-capture \.experience-mobile-frame__workspace\[data-surface-capture="true"\]\s*\{([^}]*)\}/
      )?.[1] ?? '';
    expect(captureWorkspaceRule).toContain('overflow-y: auto;');
    expect(captureWorkspaceRule).not.toContain('margin-bottom');
  });
});
