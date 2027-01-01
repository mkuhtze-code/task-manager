import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NAVIGATION_SPINE, lensForPath, spineIndexForPath } from '@/lib/navigation/spine';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('Calendar layer contract', () => {
  it('is a time lens on Today, not a fifth destination', () => {
    expect(NAVIGATION_SPINE).toHaveLength(4);
    expect(lensForPath('/calendar')).toBe('today');
    expect(spineIndexForPath('/calendar')).toBe(0);
  });

  it('reads the day with the shared list grammar', () => {
    const page = read('app/calendar/page.tsx');

    expect(page).toContain('data-surface-root="calendar"');
    expect(page).toContain('calendar-day ins-list-section');
    expect(page).toContain('calendar-list ins-object-list');
    expect(page).toContain('data-experience-object="commitment"');
    expect(page).toContain('data-commitment-origin={item.origin}');

    // The lens opens from the one date control every surface already carries,
    // as a client-side move rather than a full reload.
    const picker = read('components/SurfaceDatePicker.tsx');
    expect(picker).toContain('import Link from \'next/link\'');
    expect(picker).toContain('href="/calendar"');
    expect(picker).toContain('aria-label="Open the calendar lens"');
    expect(picker).not.toContain('href="/app/calendar"');
  });

  it('states the counted-once policy beside the number it explains', () => {
    const page = read('app/calendar/page.tsx');

    expect(page).toContain('Time lens');
    expect(page).toContain('Counted once');
    expect(page).toContain('Overlapping blocks merge.');
    expect(page).toContain('InfoTip');
    expect(page).toContain('left of the');
    expect(page).toContain('from Outlook');
    expect(page).toContain('excluded');
    expect(page).toContain('Not counted');
  });

  it('draws the same commitments as a day, a week and a month', () => {
    const page = read('app/calendar/page.tsx');
    const views = read('components/calendar/CalendarViews.tsx');

    for (const label of ["label: 'Day'", "label: 'Week'", "label: 'Month'"]) {
      expect(page).toContain(label);
    }
    expect(page).toContain('DayTimeline');
    expect(page).toContain('WeekGrid');
    expect(page).toContain('MonthGrid');
    expect(page).toContain('aria-label="Calendar view"');

    // Month chips hold for the same quick actions as day and week.
    expect(views).toContain('function MonthChip');
    expect(page).toMatch(
      /<MonthGrid[\s\S]*?onLongPress=\{\(item\) => \{\n\s*if \(teamKindForItem\(item\)\) setQuickItem\(item\);\n\s*\}\}[\s\S]*?onOpenDay=/
    );

    // Each drawing reads the shared day lens, so origin and counted minutes
    // cannot drift between views.
    expect(views).toContain('clipToDay');
    expect(views).toContain('layoutOverlaps');
    expect(views).toContain('data-origin={item.origin}');
  });

  it('lets a Dokkit meeting move, save and undo without touching Outlook', () => {
    const page = read('app/calendar/page.tsx');
    const views = read('components/calendar/CalendarViews.tsx');

    expect(views).toContain('data-draggable');
    expect(views).toContain('snapMove');
    expect(views).toContain('onPointerMove');
    expect(views).toContain('aria-keyshortcuts');
    expect(page).toContain('How to move a meeting');
    expect(page).not.toContain('calendar-move-hint');
    expect(page).toContain('authedPatch(`/api/meetings/${meeting.id}`');
    expect(page).toContain('Undo');
    expect(page).toContain('calendar-move');
  });

  it('draws four layers and keeps the fit read when one is hidden', () => {
    const page = read('app/calendar/page.tsx');
    const views = read('components/calendar/CalendarViews.tsx');
    const layerModel = read('lib/calendar/layers.ts');
    const lens = read('lib/calendar/lens.ts');
    const bar = read('components/calendar/LayerBar.tsx');

    expect(page).toContain('LayerBar');
    expect(page).toContain('buildCalendarFit');
    expect(bar).toContain('Hidden layers still count');
    expect(page).toContain('data-commitment-layer={item.layer}');
    expect(page).toContain('clashKeys={fit.clashKeys}');
    expect(views).toContain('calendar-marker');
    expect(views).toContain('calendar-band');
    expect(views).toContain('calendar-week__bands');
    expect(views).toContain('data-clash');
    expect(layerModel).toContain('CALENDAR_LAYERS');
    expect(lens).toContain("kind: 'marker'");
    expect(lens).toContain("kind: 'band'");
  });

  it('names a layer that did not load instead of reading it as empty', () => {
    const page = read('app/calendar/page.tsx');
    const strip = read('components/calendar/ClashStrip.tsx');
    const layerModel = read('lib/calendar/layers.ts');

    expect(page).toContain('failedLayers');
    expect(page).toContain('partialNote(fit)');
    expect(strip).toContain('Fit read is partial');
    expect(strip).toContain('{partial}');
    expect(layerModel).toContain('did not load');
    expect(layerModel).toContain('unavailable');
  });

  it('keeps the week rail and the day rows ruled, not boxed', () => {
    const css = read('app/calendar/calendar.css');

    expect(css).toMatch(/\.calendar-day-rail \{[^}]*grid-template-columns: repeat\(7, minmax\(0, 1fr\)\);/);
    expect(css).toMatch(/\.calendar-shell \.calendar-row \{[^}]*min-height: 64px;/);
    expect(css).toMatch(/\.calendar-shell \.calendar-header \{[^}]*border-bottom: 1px solid/);
    expect(css).not.toContain('!important');
  });
});
