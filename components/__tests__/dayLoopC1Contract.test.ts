import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

describe('Day loop C1 contract', () => {
  const layout = read('app/layout.tsx');
  const components = read('app/components.css');
  const capture = read('components/CaptureSheet.tsx');
  const reality = read('components/RealityCheckSheet.tsx');
  const header = read('components/TodayHeader.tsx');
  const today = read('components/today/TodayPage.tsx');

  it('keeps the five root CSS imports and adds no cascade family', () => {
    const imports = [...layout.matchAll(/import\s+['"]([^'"]+\.css)['"]/g)].map((match) => match[1]);
    expect(imports).toEqual([
      './tokens.css',
      './reset/base.css',
      './shell.css',
      './components.css',
      './surfaces.css',
    ]);
  });

  it('accepts a real multiline dump and keeps submit explicit', () => {
    expect(capture).toContain('<textarea');
    expect(capture).toContain('id="capture-task-text"');
    expect(capture).toContain('e.key === \'Enter\' && (e.metaKey || e.ctrlKey)');
    expect(capture).toContain('rows={3}');
    expect(capture).toContain('commitCaptureProposals');
    expect(capture).toContain('finishCaptureSuccess');
  });

  it('presents Reality Check as planned-versus-actual day close on shared chrome', () => {
    expect(reality).toContain('sheet-panel act-sheet reality-check-sheet');
    expect(reality).toContain('What actually happened?');
    expect(reality).toContain('Planned ');
    expect(reality).toContain('Recorded ');
    expect(reality).toContain('Save what happened');
    expect(reality).toContain('onReshape(updates)');
    expect(reality).toContain('reality-check-summary');
    expect(reality).toContain('outcomeCounts.done');
    expect(components).toContain('.reality-check-sheet');
    expect(components).toContain('.reality-check-summary');
    expect(components).toContain('#capture-task-text');
  });

  it('makes close-the-loop findable in the single Today More panel', () => {
    expect(header).toContain('Close the day');
    expect(header).toContain('Planned vs what happened');
    expect(header).not.toContain('Close the loop');
    expect(header).toContain('today-tools-panel');
    expect(today).toContain('hasOpenRealityWork');
  });

  it('retains the existing mutation and learning path without a second capacity model', () => {
    expect(today).toContain('tasksForRealityCheck(tasks)');
    expect(today).toContain('onReshape={applyRealityUpdates}');
    expect(today).toContain('historyObservationForUpdate(task, u)');
    expect(today).toContain('closeCompletionLoop({');
    expect(today).toContain('saveDayClose({');
    expect(today).toContain('refreshDayModel();');
    expect(today).toContain('addTaskWithOverrides={async (o) => await addTask(o)}');
    expect(today).not.toContain('realityCapacity');
  });
});
