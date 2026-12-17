import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('Meetings phone capture entry', () => {
  const chrome = read('components/AppChrome.tsx');
  const page = read('app/meetings/page.tsx');
  const instrument = read('components/meetings/MeetingsInstrument.tsx');

  it('shows the shared capture control on Meetings as well as Today', () => {
    expect(chrome).toContain("(pathname === '/' || pathname === '/meetings' || pathname === '/calendar')");
    expect(chrome).toContain('<SurfaceCapture label={captureLabel} onOpen={requestCaptureOpen} />');
    expect(chrome).toContain("data-surface-capture={showSurfaceCapture ? 'true' : undefined}");
  });

  it('sends Meeting capture to Today instead of an entry form on Meetings', () => {
    expect(page).toContain("registerDesktopPrimaryAction('Capture on Today', () => router.push('/?capture=1'))");
    expect(page).not.toContain('<NewMeetingSheet');
    expect(instrument).toContain('primaryLabel={p.canCapture?\'Capture on Today\':undefined}');
    expect(instrument).toContain('primaryHref={p.canCapture?\'/?capture=1\':undefined}');
    expect(page).toContain('canCapture={isDesktop ? canMeetings : false}');
  });
});
