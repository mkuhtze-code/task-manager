// @vitest-environment happy-dom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import InfoTip from '@/components/InfoTip';

describe('InfoTip', () => {
  it('opens from the keyboard button, names the dialog, and closes on Escape', async () => {
    render(<InfoTip label="About calendar layers">All four layers count.</InfoTip>);
    const trigger = screen.getByRole('button', { name: 'About calendar layers' });
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(trigger);
    const panel = await screen.findByRole('dialog', { name: 'About calendar layers' });
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(trigger.getAttribute('aria-controls')).toBe(panel.id);
    await waitFor(() => expect(document.activeElement).toBe(panel));

    fireEvent.keyDown(panel, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('does not trap Tab and closes on an outside tap', async () => {
    render(
      <div>
        <InfoTip label="About drive files">Dokkit does not move files.</InfoTip>
        <button type="button">Next action</button>
      </div>,
    );
    const trigger = screen.getByRole('button', { name: 'About drive files' });
    fireEvent.click(trigger);
    const panel = await screen.findByRole('dialog');
    const next = screen.getByRole('button', { name: 'Next action' });
    next.focus();
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    document.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(false);

    fireEvent.touchStart(document.body);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(panel).toBeTruthy();
  });
});
