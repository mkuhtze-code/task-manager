import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('Meetings create entry', () => {
  const chrome = read('components/AppChrome.tsx');
  const page = read('app/meetings/page.tsx');
  const instrument = read('components/meetings/MeetingsInstrument.tsx');

  it('shows the shared capture control on Meetings as well as Today', () => {
    expect(chrome).toContain("(pathname === '/' || pathname === '/meetings' || pathname === '/calendar')");
    expect(chrome).toContain('<SurfaceCapture label={captureLabel} onOpen={requestCaptureOpen} />');
    expect(chrome).toContain("data-surface-capture={showSurfaceCapture ? 'true' : undefined}");
  });

  it('restores the direct Add meeting form on Meetings on phone and desktop', () => {
    expect(page).toContain("import AddMeetingSheet from '@/components/meetings/AddMeetingSheet'");
    expect(page).toContain("registerDesktopPrimaryAction('Add meeting', () => setNewMeetingOpen(true))");
    expect(page).toContain('<AddMeetingSheet');
    expect(page).toContain('initialDate={selectedDate ?? undefined}');
    expect(page).toContain('onCreate={createMeeting}');
    expect(page).toContain('canCreate={canMeetings}');
    expect(page).toContain('onCreate={() => setNewMeetingOpen(true)}');
    expect(page).not.toContain('canCreate={isDesktop ? canMeetings : false}');
    expect(page).toContain('<NewMeetingSheet');
    expect(instrument).toContain('primaryLabel="Add meeting"');
    expect(instrument).toContain('primaryTestId="meetings-add-primary"');
    expect(instrument).toContain('onPrimary={p.canCreate && p.onCreate ? p.onCreate : undefined}');
  });

  it('keeps Capture on Today as a secondary desktop link', () => {
    expect(instrument).toContain("secondaryLabel={p.canCapture?'Capture on Today':undefined}");
    expect(instrument).toContain("secondaryHref={p.canCapture?'/?capture=1':undefined}");
    expect(instrument).toContain('secondaryTestId="meetings-capture-link"');
    expect(page).toContain('canCapture={isDesktop ? canMeetings : false}');
  });

  it('sends day-only Add meeting saves with a planned date and offers Undo', () => {
    expect(page).toContain('plannedDate: payload.plannedDate');
    expect(page).toContain('participants: payload.participants');
    expect(page).toContain('Meeting added.');
    expect(page).toContain('Undo');
  });
});
