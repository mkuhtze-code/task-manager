'use client';

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabaseClient';

/**
 * Settings glyph.
 *
 * One eight-tooth gear with a round hub. Even tooth spacing, one optical
 * weight and a 3-unit inner radius keep it legible at 18px and at 44px.
 */
function GearIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export type GearMenuPosition = { top: number; left: number; maxHeight: number };

const GEAR_HISTORY_KEY = '__dokkitGearMenu';

function isGearHistoryEntry(): boolean {
  const state = window.history.state as Record<string, unknown> | null;
  return Boolean(state && state[GEAR_HISTORY_KEY] === true);
}

function stripGearHistoryEntry() {
  const state = window.history.state as Record<string, unknown> | null;
  if (!state || state[GEAR_HISTORY_KEY] !== true) return;
  const next = { ...state };
  delete next[GEAR_HISTORY_KEY];
  window.history.replaceState(next, '');
}

/**
 * Keep the menu inside the visible screen. The old code pinned its right edge
 * to the trigger, so a gear near the left edge pushed the menu off screen.
 */
export function computeGearMenuPosition({
  trigger,
  viewport,
  menuWidth,
  menuHeight,
}: {
  trigger: { left: number; right: number; top: number; bottom: number };
  viewport: { left: number; top: number; width: number; height: number };
  menuWidth: number;
  menuHeight: number;
}): GearMenuPosition {
  const edge = 8;
  const maxMenuHeight = 320;
  const width = Math.min(menuWidth, Math.max(1, viewport.width - edge * 2));
  const preferredHeight = Math.min(menuHeight, maxMenuHeight, Math.max(1, viewport.height - edge * 2));
  const below = Math.max(0, viewport.top + viewport.height - edge - trigger.bottom - edge);
  const above = Math.max(0, trigger.top - viewport.top - edge - edge);
  const placeBelow = below >= Math.min(preferredHeight, 180) || below >= above;
  const available = placeBelow ? below : above;
  const height = Math.max(1, Math.min(preferredHeight, available));
  const top = placeBelow
    ? Math.min(trigger.bottom + edge, viewport.top + viewport.height - edge - height)
    : Math.max(viewport.top + edge, trigger.top - height - edge);
  const preferredLeft = trigger.right - width;
  const maxLeft = viewport.left + viewport.width - edge - width;
  const left = Math.min(Math.max(preferredLeft, viewport.left + edge), Math.max(viewport.left + edge, maxLeft));
  return {
    top: Math.round(top),
    left: Math.round(left),
    maxHeight: Math.round(height),
  };
}

// userId: when the mounting page already knows who is signed in, passing
// it here skips a redundant getSession() round-trip per mount. Optional —
// without it the menu resolves the session itself, so existing call sites
// keep working unchanged.
export default function GearMenu({
  context = 'work',
  userId,
}: {
  context?: 'work' | 'travel' | 'jobs';
  userId?: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [menuPos, setMenuPos] = useState<GearMenuPosition | null>(null);
  const [menuClosing, setMenuClosing] = useState(false);
  const closingTimerRef = useRef<number | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMounted(true);
    return () => {
      if (closingTimerRef.current !== null) window.clearTimeout(closingTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (userId) {
      checkAdmin(userId);
      return;
    }
    supabase.auth.getSession().then(({ data }) => {
      const session = data.session;
      if (session) checkAdmin(session.user.id);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  async function checkAdmin(uid: string) {
    const { data } = await supabase
      .from('admins')
      .select('user_id')
      .eq('user_id', uid)
      .maybeSingle();
    setIsAdmin(!!data);
  }

  function placeMenu() {
    const btn = btnRef.current;
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    const vv = window.visualViewport;
    setMenuPos(
      computeGearMenuPosition({
        trigger: { left: r.left, right: r.right, top: r.top, bottom: r.bottom },
        viewport: {
          left: vv?.offsetLeft ?? 0,
          top: vv?.offsetTop ?? 0,
          width: vv?.width ?? window.innerWidth,
          height: vv?.height ?? window.innerHeight,
        },
        menuWidth: menuRef.current?.offsetWidth || 248,
        menuHeight: menuRef.current?.scrollHeight || 320,
      })
    );
  }

  // The open menu owns the top layer. Hide the floating capture control while
  // it is open so the two controls never overlap.
  useEffect(() => {
    if (!menuOpen) return;
    document.body.setAttribute('data-gear-open', 'true');
    return () => {
      document.body.removeAttribute('data-gear-open');
    };
  }, [menuOpen]);

  useLayoutEffect(() => {
    if (!menuOpen && !menuClosing) {
      setMenuPos(null);
      return;
    }
    placeMenu();
    function onReposition() {
      placeMenu();
    }
    window.addEventListener('resize', onReposition);
    window.addEventListener('scroll', onReposition, true);
    window.visualViewport?.addEventListener('resize', onReposition);
    window.visualViewport?.addEventListener('scroll', onReposition);
    return () => {
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
      window.visualViewport?.removeEventListener('resize', onReposition);
      window.visualViewport?.removeEventListener('scroll', onReposition);
    };
  }, [menuOpen, menuClosing, isAdmin]);

  // Place the menu in the browser top layer so sticky app chrome cannot cover it.
  useLayoutEffect(() => {
    if (!menuOpen || !menuPos) return;
    const menu = menuRef.current;
    if (!menu) return;
    try {
      if (!menu.matches(':popover-open')) menu.showPopover();
    } catch {
      // Older WebViews still use the maximum fixed z-index from the portal.
    }
  }, [menuOpen, menuPos]);

  function closeMenu({ back = false }: { back?: boolean } = {}) {
    if (!menuOpen) return;
    if (closingTimerRef.current !== null) window.clearTimeout(closingTimerRef.current);
    const reduced =
      typeof window.matchMedia !== 'function' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setMenuClosing(false);
      setMenuOpen(false);
    } else {
      setMenuClosing(true);
      setMenuOpen(false);
      closingTimerRef.current = window.setTimeout(() => {
        setMenuClosing(false);
        closingTimerRef.current = null;
      }, 150);
    }
    if (!isGearHistoryEntry()) return;
    if (back) window.history.back();
    else stripGearHistoryEntry();
  }

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      const t = e.target as Node;
      if (btnRef.current?.contains(t)) return;
      if (menuRef.current?.contains(t)) return;
      closeMenu({ back: true });
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') closeMenu({ back: true });
    }
    function handlePopState() {
      setMenuOpen(false);
      setMenuClosing(false);
    }
    if (!menuOpen) return;
    if (!isGearHistoryEntry()) {
      try {
        window.history.pushState(
          { ...(window.history.state ?? {}), [GEAR_HISTORY_KEY]: true },
          ''
        );
      } catch {
        // History is unavailable in some embedded WebViews; Escape and outside tap still close.
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    window.addEventListener('popstate', handlePopState);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
      window.removeEventListener('popstate', handlePopState);
    };
  }, [menuOpen]);

  async function handleLogOut() {
    closeMenu();
    await supabase.auth.signOut();
    router.push('/');
  }

  const feedbackHref =
    context === 'travel'
      ? '/feedback?from=travel'
      : context === 'jobs'
        ? '/feedback?from=jobs'
        : '/feedback';

  const dropdown =
    (menuOpen || menuClosing) && mounted && menuPos
      ? createPortal(
          <div
            ref={menuRef}
            className={`gear-dropdown gear-dropdown-portal motion-origin ${menuClosing ? 'motion-origin-out' : 'motion-origin-in'}`}
            role="menu"
            popover="manual"
            style={{
              position: 'fixed',
              top: menuPos.top,
              left: menuPos.left,
              margin: 0,
              zIndex: 2147483647,
              maxHeight: menuPos.maxHeight,
              maxWidth: 'calc(100vw - 16px)',
              overflowY: 'auto',
              overscrollBehavior: 'contain',
              ...(btnRef.current
                ? (() => {
                    const rect = btnRef.current.getBoundingClientRect();
                    const width = menuRef.current?.offsetWidth || 248;
                    const height = menuRef.current?.offsetHeight || menuPos.maxHeight;
                    const ox = Math.max(0, Math.min(width, rect.left + rect.width / 2 - menuPos.left));
                    const oy = Math.max(0, Math.min(height, rect.top + rect.height / 2 - menuPos.top));
                    return {
                      transformOrigin: `${Math.round(ox)}px ${Math.round(oy)}px`,
                      ['--motion-origin-x' as string]: `${Math.round(ox)}px`,
                      ['--motion-origin-y' as string]: `${Math.round(oy)}px`,
                    } as CSSProperties;
                  })()
                : {}),
            }}
          >
            <Link
              href="/help"
              className="gear-dropdown-item"
              role="menuitem"
              onClick={() => closeMenu()}
            >
              Help
            </Link>
            {pathname !== '/analytics' && pathname !== '/preferences' && (
              <>
                <Link
                  href="/analytics"
                  className="gear-dropdown-item"
                  role="menuitem"
                  onClick={() => closeMenu()}
                >
                  Analytics
                </Link>
                <Link
                  href="/preferences"
                  className="gear-dropdown-item"
                  role="menuitem"
                  onClick={() => closeMenu()}
                >
                  Preferences
                </Link>
              </>
            )}
            <Link
              href="/connections"
              className="gear-dropdown-item"
              role="menuitem"
              onClick={() => closeMenu()}
            >
              Connections
            </Link>
            <Link
              href="/account"
              className="gear-dropdown-item"
              role="menuitem"
              onClick={() => closeMenu()}
            >
              Account
            </Link>
            <Link
              href={feedbackHref}
              className="gear-dropdown-item"
              role="menuitem"
              onClick={() => closeMenu()}
            >
              Feedback
            </Link>
            {isAdmin && (
              <Link
                href="/admin"
                className="gear-dropdown-item"
                role="menuitem"
                onClick={() => closeMenu()}
              >
                Admin
              </Link>
            )}
            <div className="gear-dropdown-divider" />
            <button
              type="button"
              className="gear-dropdown-item destructive"
              role="menuitem"
              onClick={handleLogOut}
            >
              Log out
            </button>
          </div>,
          document.body
        )
      : null;

  return (
    <div className="gear-menu-wrap" onClick={(e) => e.stopPropagation()}>
      <button
        ref={btnRef}
        type="button"
        className="gear-btn"
        onClick={() => (menuOpen ? closeMenu({ back: true }) : (closingTimerRef.current !== null && window.clearTimeout(closingTimerRef.current), setMenuClosing(false), setMenuOpen(true)))}
        aria-label="Settings and tools"
        title="Settings and tools"
        aria-expanded={menuOpen}
        aria-haspopup="menu"
      >
        <GearIcon />
      </button>
      {dropdown}
    </div>
  );
}
