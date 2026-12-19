'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname, useRouter } from 'next/navigation';
import { requestCaptureOpen } from '@/lib/captureOpen';

const GO_TO: Record<string, { label: string; path: string }> = {
  t: { label: 'Today', path: '/' },
  j: { label: 'Jobs', path: '/jobs' },
  m: { label: 'Meetings', path: '/meetings' },
  r: { label: 'Travel', path: '/travel' },
  c: { label: 'Calendar', path: '/calendar' },
  i: { label: 'Incoming', path: '/incoming' },
};

const SHORTCUTS: Array<{ keys: string[]; label: string }> = [
  { keys: ['Ctrl / ⌘', 'K'], label: 'Search destinations, records and actions' },
  { keys: ['/'], label: 'Search destinations, records and actions' },
  { keys: ['C'], label: 'Capture a thought' },
  { keys: ['G', 'then T / J / M / R / C / I'], label: 'Go to Today, Jobs, Meetings, Travel, Calendar or Incoming' },
  { keys: ['J', 'K'], label: 'Move through tasks and registers' },
  { keys: ['D'], label: 'Complete the focused or next task' },
  { keys: ['S'], label: 'Start or stop the focused task' },
  { keys: ['?'], label: 'Open this shortcut guide' },
  { keys: ['['], label: 'Collapse or expand the sidebar' },
  { keys: ['Right-click'], label: 'Open a task context menu' },
  { keys: ['Esc'], label: 'Close menus and sheets' },
];

/**
 * Desktop keyboard layer: global shortcuts, the shortcut help sheet and the
 * key-driven task actions. Typing fields and open modal dialogs always win.
 */
export default function DesktopCommandLayer() {
  const pathname = usePathname() || '/';
  const router = useRouter();
  const [helpOpen, setHelpOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const pendingG = useRef<number | null>(null);

  useEffect(() => {
    const openHelp = () => setHelpOpen(true);
    window.addEventListener('dokkit:open-shortcut-help', openHelp);
    return () => window.removeEventListener('dokkit:open-shortcut-help', openHelp);
  }, []);

  useEffect(() => {
    if (!helpOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    requestAnimationFrame(() => closeRef.current?.focus());
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setHelpOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus?.({ preventScroll: true });
    };
  }, [helpOpen]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          (target.closest instanceof Function && target.closest('[contenteditable="true"]')))
      ) {
        return;
      }
      if (event.key === '?') {
        event.preventDefault();
        setHelpOpen(true);
        return;
      }
      if (event.key === '[') {
        event.preventDefault();
        window.dispatchEvent(new Event('dokkit:toggle-sidebar'));
        return;
      }
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;

      if (pendingG.current !== null) {
        window.clearTimeout(pendingG.current);
        pendingG.current = null;
        const destination = GO_TO[event.key.toLowerCase()];
        if (destination) {
          event.preventDefault();
          if (destination.path !== pathname) router.push(destination.path);
        }
        return;
      }

      const key = event.key.toLowerCase();
      if (key === 'g') {
        event.preventDefault();
        pendingG.current = window.setTimeout(() => {
          pendingG.current = null;
        }, 1200);
        return;
      }
      if (event.key === '/') {
        event.preventDefault();
        window.dispatchEvent(new Event('dokkit:open-quick-switcher'));
        return;
      }
      if (key === 'c') {
        event.preventDefault();
        if (pathname === '/') requestCaptureOpen();
        else router.push('/?capture=1');
        return;
      }
      if (key === 'd' || key === 's') {
        event.preventDefault();
        window.dispatchEvent(
          new CustomEvent('dokkit:task-action', {
            detail: { action: key === 'd' ? 'complete' : 'toggle-start' },
          })
        );
      }
    }
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (pendingG.current !== null) window.clearTimeout(pendingG.current);
    };
  }, [pathname, router]);

  if (!helpOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="desk-shortcut-sheet__backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) setHelpOpen(false);
      }}
    >
      <section
        className="desk-shortcut-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        data-testid="desktop-shortcut-sheet"
      >
        <header className="desk-shortcut-sheet__header">
          <div>
            <span className="desk-shortcut-sheet__eyebrow">DESKTOP</span>
            <h2>Keyboard shortcuts</h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="desk-shortcut-sheet__close"
            onClick={() => setHelpOpen(false)}
            aria-label="Close keyboard shortcuts"
          >
            Esc
          </button>
        </header>
        <dl className="desk-shortcut-sheet__list">
          {SHORTCUTS.map((shortcut, index) => (
            <div key={`${shortcut.label}-${index}`} className="desk-shortcut-sheet__row">
              <dt>
                {shortcut.keys.map((key) => (
                  <kbd key={key}>{key}</kbd>
                ))}
              </dt>
              <dd>{shortcut.label}</dd>
            </div>
          ))}
        </dl>
        <footer className="desk-shortcut-sheet__footer">
          Shortcuts pause while you type in a field or when a dialog is open.
        </footer>
      </section>
    </div>,
    document.body
  );
}
