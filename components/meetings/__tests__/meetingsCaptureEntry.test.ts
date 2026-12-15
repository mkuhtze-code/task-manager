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

  it('opens the existing NewMeetingSheet through the registered Record action', () => {
    expect(page).toContain("registerDesktopPrimaryAction('Record', () => setNewMeetingOpen(true))");
    expect(page).toContain('<NewMeetingSheet');
    expect(page).toContain('onCreate={createMeeting}');
  });

  it('keeps Record inside the instrument on desktop only, so the phone has one add control', () => {
    expect(instrument).toContain('primaryLabel="Record"');
    expect(page).toContain('canRecord={isDesktop ? canMeetings : false}');
    expect(page).toContain('onRecord={isDesktop ? () => setNewMeetingOpen(true) : undefined}');
  });
});
