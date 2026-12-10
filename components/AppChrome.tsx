'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import ActiveTimerBar from '@/components/ActiveTimerBar';
import IncomingAttention from '@/components/IncomingAttention';
import TravelAwarenessBanner from '@/components/TravelAwarenessBanner';
import { OfflineStatusBar } from '@/components/OfflineStatusBar';
import { TodayHeader } from '@/components/TodayHeader';
import GearMenu from '@/components/GearMenu';
import { useTodayAuth } from '@/hooks/useTodayAuth';
import { useTodayHeaderState } from '@/components/today/TodayHeaderState';
import DesktopContextStrip from '@/components/DesktopContextStrip';
import DesktopSidebar from '@/components/DesktopSidebar';
import DesktopWorkspace, { type DesktopWorkspaceSurface } from '@/components/DesktopWorkspace';
import { useSurfaceMode } from '@/hooks/useSurfaceMode';
import AppShell, { type InstrumentLens } from '@/components/instrument/AppShell';
import SystemDock from '@/components/instrument/SystemDock';
import SurfaceCapture from '@/components/instrument/SurfaceCapture';
import { getDesktopPrimaryAction, requestCaptureOpen, subscribeDesktopPrimaryAction } from '@/lib/captureOpen';

const SURFACE_PATHS = ['/', '/jobs', '/meetings', '/travel'] as const;
type SwipePoint = { x: number; y: number; ignored: boolean };

/**
 * Dokkit application chrome.
 *
 * Desktop is not a second product.
 * It is the same Dokkit surface presented with more room.
 *
 * Mobile surface swipes are deliberately attached to the content region only:
 * the existing context and timer chrome are not part of the gesture area.
 */
export default function AppChrome({
  children,
}: {
  children: React.ReactNode;
}) {
  const { isDesktop } = useSurfaceMode();
  const { session } = useTodayAuth();
  const { headerProps } = useTodayHeaderState();
  const pathname = usePathname();
  const router = useRouter();
  const touchStart = useRef<SwipePoint | null>(null);
  const pendingDirection = useRef<'next' | 'previous' | null>(null);
  const [enterDirection, setEnterDirection] = useState<'next' | 'previous' | null>(null);
  const [primaryAction, setPrimaryAction] = useState(() => getDesktopPrimaryAction());

  // The dock carries the one settings control. The floating capture control
  // carries the one create action. Both sit at the same point on every
  // mobile surface, so nothing has to move between pages.
  const captureLabel = primaryAction && primaryAction.label !== 'Dock it' ? primaryAction.label : 'Capture';
  const showSurfaceCapture =
    Boolean(session?.user?.id) && currentSurfaceIndex(pathname) >= 0 && Boolean(primaryAction);

  useEffect(() => {
    const refresh = () => setPrimaryAction(getDesktopPrimaryAction());
    refresh();
    return subscribeDesktopPrimaryAction(refresh);
  }, []);

  useEffect(() => {
    const direction = pendingDirection.current;
    pendingDirection.current = null;
    if (!direction) return;
    setEnterDirection(direction);
    const timeout = window.setTimeout(() => setEnterDirection(null), 240);
    return () => window.clearTimeout(timeout);
  }, [pathname]);

  // These pages already carry a gear menu: AppHeader on the settings pages.
  // The shell does not add a second one.

  function currentSurfaceIndex(path: string | null) {
    if (!path) return -1;
    if (path === '/') return 0;
    if (path === '/jobs' || path.startsWith('/jobs/')) return 1;
    if (path === '/meetings' || path.startsWith('/meetings/')) return 2;
    if (path === '/travel' || path.startsWith('/travel/')) return 3;
    return -1;
  }

  function onTouchStart(event: React.TouchEvent<HTMLDivElement>) {
    const target = event.target;
    const ignored =
      target instanceof Element &&
      Boolean(
        target.closest(
          'input, textarea, select, [contenteditable="true"], [data-no-surface-swipe], .sheet-overlay, .surface-nav, .surface-tabs, [data-horizontal-scroll]'
        )
      );
    const touch = event.touches[0];
    touchStart.current = {
      x: touch.clientX,
      y: touch.clientY,
      ignored: ignored || currentSurfaceIndex(pathname) < 0,
    };
  }

  function onTouchEnd(event: React.TouchEvent<HTMLDivElement>) {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start || start.ignored || isDesktop) return;

    const touch = event.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;

    // Require a clear horizontal intent so vertical scrolling remains natural.
    if (Math.abs(dx) < 76 || Math.abs(dx) < Math.abs(dy) * 1.35) return;

    const current = currentSurfaceIndex(pathname);
    const next = current + (dx < 0 ? 1 : -1);
    if (current < 0 || next < 0 || next >= SURFACE_PATHS.length) return;

    pendingDirection.current = dx < 0 ? 'next' : 'previous';
    router.push(SURFACE_PATHS[next]);
  }

  if (isDesktop) {
    return (
      <div className="desk-shell">
        {/* Today has no create button in its body, so the shared capture control
            is its one way in. Jobs, Meetings and Travel keep the create action
            their instrument already carries. */}
        {showSurfaceCapture && pathname === '/' ? (
          <SurfaceCapture label={captureLabel} onOpen={requestCaptureOpen} />
        ) : null}
        <DesktopSidebar />

        <div className="desk-main">
          <ActiveTimerBar />

          <DesktopContextStrip />

          {session?.user?.id && (
            <>
              <TravelAwarenessBanner userId={session.user.id} />
              <OfflineStatusBar userId={session.user.id} />
            </>
          )}

          {pathname === '/' && session?.user?.id && headerProps && (
            <div className="persistent-today-header-shell">
              <TodayHeader
                {...headerProps}
              />
            </div>
          )}

          <AppShell
            lens={currentSurfaceIndex(pathname) === 1 ? 'jobs' : currentSurfaceIndex(pathname) === 2 ? 'meetings' : currentSurfaceIndex(pathname) === 3 ? 'travel' : 'today'}
            dock={null}
          >
            <div
              className={`desk-main-body${pathname !== '/' && (pathname.startsWith('/jobs') || pathname.startsWith('/meetings') || pathname.startsWith('/travel')) ? ' desk-main-body--workspace' : ''}`}
              id="main-content"
              role="main"
            >
              {pathname !== '/' && (pathname.startsWith('/jobs') || pathname.startsWith('/meetings') || pathname.startsWith('/travel')) ? (
                <DesktopWorkspace
                  surface={(pathname.startsWith('/jobs') ? 'jobs' : pathname.startsWith('/meetings') ? 'meetings' : 'travel') as DesktopWorkspaceSurface}
                  main={children}
                />
              ) : children}
            </div>
          </AppShell>
        </div>
      </div>
    );
  }

  return (
    <div className="experience-mobile-frame">
      <div className="experience-mobile-frame__signals" aria-label="Current status">
        <ActiveTimerBar />
        {session?.user?.id && <IncomingAttention />}
      </div>

      {showSurfaceCapture ? (
        <SurfaceCapture label={captureLabel} onOpen={requestCaptureOpen} />
      ) : null}
      <AppShell
        lens={currentSurfaceIndex(pathname) === 1 ? 'jobs' : currentSurfaceIndex(pathname) === 2 ? 'meetings' : currentSurfaceIndex(pathname) === 3 ? 'travel' : 'today'}
        dock={
          session?.user?.id && (currentSurfaceIndex(pathname) >= 0 || pathname.startsWith('/incoming')) ? (
            <SystemDock
              lens={currentSurfaceIndex(pathname) === 1 ? 'jobs' : currentSurfaceIndex(pathname) === 2 ? 'meetings' : currentSurfaceIndex(pathname) === 3 ? 'travel' : 'today'}
              settings={
                session?.user?.id ? (
                  <GearMenu
                    context={pathname.startsWith('/travel') ? 'travel' : pathname.startsWith('/jobs') ? 'jobs' : 'work'}
                    userId={session.user.id}
                  />
                ) : null
              }
            />
          ) : null
        }
      >
        <main
          id="main-content"
          data-today-unified-scroll={pathname === '/' ? 'true' : undefined}
          className={`experience-mobile-frame__workspace${enterDirection ? ` surface-page-enter-${enterDirection}` : ''}`}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
          onTouchCancel={() => {
            touchStart.current = null;
          }}
        >
          {pathname === '/' && session?.user?.id && headerProps ? (
            <div className="instrument-shell__header-stack today-unified-scroll__header">
              <TodayHeader {...headerProps} />
            </div>
          ) : null}
          {session?.user?.id ? <TravelAwarenessBanner userId={session.user.id} /> : null}
          {session?.user?.id ? <OfflineStatusBar userId={session.user.id} /> : null}
          {children}
        </main>
      </AppShell>
    </div>
  );
}
