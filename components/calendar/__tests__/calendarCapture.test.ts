import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('calendar capture entry', () => {
  const chrome = read('components/AppChrome.tsx');
  const page = read('app/calendar/page.tsx');

  it('shows the shared phone capture control on Calendar', () => {
    expect(chrome).toContain(
      "(pathname === '/' || pathname === '/meetings' || pathname === '/calendar')"
    );
    expect(chrome).toContain('<SurfaceCapture label={captureLabel} onOpen={requestCaptureOpen} />');
    expect(chrome).toContain("data-surface-capture={showSurfaceCapture ? 'true' : undefined}");
  });

  it('opens the normal capture sheet with the viewed day preset', () => {
    expect(page).toContain("registerDesktopPrimaryAction('Capture'");
    expect(page).toContain('setCaptureSurfaceDate(anchorKey)');
    expect(page).toContain('captureSurfaceDate={captureSurfaceDate}');
    expect(page).toContain('setCaptureSurfaceDate={setCaptureSurfaceDate}');
    expect(page).toContain('showReminderField={showReminderField}');
  });

  it('goes through the shared capture proposal path and keeps typed dates and times', () => {
    expect(page).toContain('<CaptureSheet');
    expect(page).toContain('addTaskWithOverrides={async (overrides: CaptureCommitOverrides) => await addTask(overrides)}');
    expect(page).toContain('supportsCaptureUpdates={false}');
    expect(page).toContain('overrides?.surfaceDate !== undefined');
    expect(page).toContain('overrides?.intendedTime ?? null');
    // A typed proposal date wins over the context day; the context is only a fallback.
    expect(page).toMatch(
      /overrides\?\.surfaceDate !== undefined\s*\?\s*overrides\.surfaceDate\s*:\s*showReminderField && captureSurfaceDate\.length > 0\s*\?\s*captureSurfaceDate\s*:\s*null/
    );
  });

  it('places the saved item on its day at once and keeps it across reloads', () => {
    expect(page).toContain('localTasksRef.current');
    expect(page).toMatch(/setTasks\(\(current\) => \[\s*\.\.\.current\.filter/);
    expect(page).toContain('const locallyCaptured = localTasksRef.current.filter');
    expect(page).toContain('return lensTask.id');
  });
});
