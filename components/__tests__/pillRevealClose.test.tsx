// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PillReveal from '@/components/PillReveal';

afterEach(() => cleanup());

describe('PillReveal closing', () => {
  it('notifies onClose when the panel closes by outside tap, Escape or trigger', () => {
    const onClose = vi.fn();
    render(
      <PillReveal label="Notes" onClose={onClose}>
        <textarea aria-label="Note text" defaultValue="Agreed to move the soil pipe run." />
      </PillReveal>,
    );

    const trigger = screen.getByRole('button', { name: 'Notes' });
    fireEvent.click(trigger);
    expect(screen.getByRole('dialog', { name: 'Notes' })).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(trigger);
    fireEvent.keyDown(screen.getByLabelText('Note text'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.click(trigger);
    fireEvent.click(trigger);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it('wires the meeting Notes panel to save its draft when the panel closes', () => {
    const page = readFileSync(join(process.cwd(), 'app/meetings/[meetingId]/page.tsx'), 'utf8');
    expect(page).toContain('function closeSheet() {');
    expect(page).toContain("if (sheetPanel === 'notes') void saveNotes();");
  });
});
