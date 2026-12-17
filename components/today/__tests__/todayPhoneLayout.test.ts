import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('Today phone layout', () => {
  const dialCss = read('components/today/DayDial.css');
  const todayCss = read('app/today.css');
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

  it('keeps the available TIME dial readable on the dark hero', () => {
    expect(todayCss).toMatch(
      /\.today-hero \.today-capacity-gauge\[data-capacity-state="available"\] \.today-capacity-gauge__copy strong\s*\{[^}]*color:\s*var\(--today-hero-ink\);/
    );
    expect(todayCss).toMatch(
      /\.today-hero \.today-capacity-gauge\[data-capacity-state="available"\] \.today-capacity-gauge__kicker\s*\{[^}]*color:\s*var\(--today-hero-muted\);/
    );
  });

  it('keeps the full-height scroller and enough padding to clear the fixed capture control', () => {
    expect(shellCss).toMatch(
      /\.experience-mobile-frame__workspace\[data-surface-capture="true"\]\s*\{[^}]*padding-bottom:\s*calc\(184px \+ env\(safe-area-inset-bottom,\s*0px\)\);/
    );
    expect(shellCss).toMatch(/\.surface-capture-fab\s*\{[^}]*bottom:\s*calc\(96px \+ env\(safe-area-inset-bottom,\s*0px\)\);/);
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
