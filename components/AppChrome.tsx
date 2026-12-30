'use client';

import { startTransition, useEffect, useLayoutEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import ActiveTimerBar from '@/components/ActiveTimerBar';
import IncomingAttention from '@/components/IncomingAttention';
import TravelAwarenessBanner from '@/components/TravelAwarenessBanner';
import { OfflineStatusBar } from '@/components/OfflineStatusBar';
import { TodayHeader } from '@/components/TodayHeader';
import GearMenu from '@/components/GearMenu';
import { useTodayAuth } from '@/hooks/useTodayAuth';
import { useTodayHeaderState } from '@/components/today/TodayHeaderState';
import type { DesktopWorkspaceSurface } from '@/components/DesktopWorkspace';
import { DeferredMount } from '@/components/DeferredMount';
import { useSurfaceMode } from '@/hooks/useSurfaceMode';
import { useKeyboardViewport, usePhoneLandscape } from '@/hooks/usePhoneLandscape';
import AppShell, { type InstrumentLens } from '@/components/instrument/AppShell';
import SystemDock from '@/components/instrument/SystemDock';
import SurfaceCapture from '@/components/instrument/SurfaceCapture';
import { getDesktopPrimaryAction, requestCaptureOpen, subscribeDesktopPrimaryAction } from '@/lib/captureOpen';
import { lensForPath } from '@/lib/navigation/spine';
import { OfflineSyncBootstrap } from '@/components/OfflineSyncBootstrap';
import AdminAnnouncementBanner from '@/components/AdminAnnouncementBanner';
import PrimaryScreenPrefetcher from '@/components/PrimaryScreenPrefetcher';
import DesktopWorkspace from '@/components/DesktopWorkspace';
import { SurfaceHeaderSlotContext } from '@/components/SurfaceHeaderSlot';

// Overlays that the first screen does not need load in their own chunks after idle.
const DesktopContextStrip = dynamic(() => import('@/components/DesktopContextStrip'), { ssr: false });
const DesktopSidebar = dynamic(() => import('@/components/DesktopSidebar'), { ssr: false });
const DesktopCommandLayer = dynamic(() => import('@/components/DesktopCommandLayer'));
const TaskMoveUndoToast = dynamic(() => import('@/components/TaskMoveUndoToast'));
const TutorialCue = dynamic(() => import('@/components/help/TutorialCue'));
const WalkthroughHost = dynamic(() => import('@/components/help/WalkthroughHost'));

/**
 * Dokkit application chrome.
 *
 * Desktop is not a second product.
 * It is the same Dokkit surface presented with more room.
 *
 * Tabs in the dock change screens. Content does not swipe between top-level
 * surfaces, so calendar and task-row gestures never move the whole screen.
 */
export default function AppChrome({
  children,
}: {
  children: React.ReactNode;
}) {
  const useIsomorphicLayoutEffect =
    typeof window === 'undefined' ? useEffect : useLayoutEffect;
  const { isDesktop } = useSurfaceMode();
  const { isPhoneLandscape } = usePhoneLandscape();
  useKeyboardViewport(isPhoneLandscape);
  const { session, authReady } = useTodayAuth();
  const { headerProps } = useTodayHeaderState();
  const pathname = usePathname();
  const lens = lensForPath(pathname);
  const isAdminRoute = pathname === '/admin' || pathname.startsWith('/admin/');
  // Account recovery and assistant consent are public auth pages. They keep
  // their own centred card without the workspace rail, timer or banners even
  // when the link carries a session.
  const isStandaloneAuth =
    pathname === '/reset-password' ||
    pathname === '/oauth/consent' ||
    pathname.startsWith('/oauth/consent/');
  const signedIn = Boolean(session?.user?.id);
  // A returning browser carries this hint before auth resolves. Use it to keep
  // the desktop shell steady instead of flashing the signed-out page and then
  // swapping to the full shell once the session arrives.
  const [hasSignedInHint, setHasSignedInHint] = useState(false);
  useIsomorphicLayoutEffect(() => {
    try {
      setHasSignedInHint(window.localStorage.getItem('dokkit-has-signed-in') === 'true');
    } catch {
      // Storage can be unavailable; authReady still settles the shell.
    }
  }, []);
  const isTeamsHome = pathname === '/teams';
  const isMainHeaderRoute =
    pathname === '/' ||
    pathname.startsWith('/jobs') ||
    pathname.startsWith('/meetings') ||
    pathname.startsWith('/travel');
  // The phone dock is permanent on every signed-in screen, including
  // Connections, Claude/MCP, Incoming, admin and detail routes.
  const hasMobileDock = Boolean(session?.user?.id);
  const mobileLens = isTeamsHome ? 'today' : lens ?? 'today';
  const [primaryAction, setPrimaryAction] = useState(() => getDesktopPrimaryAction());
  // One header slot for Today, Jobs, Meetings and Travel. Today renders in it
  // directly; the other three portal their header into it.
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null);

  // If a new tap lands while a header view transition is still running, skip
  // the old transition first so the previous route update commits before the
  // next navigation starts. This keeps rapid tab taps on the last tap.
  useIsomorphicLayoutEffect(() => {
    if (typeof document === 'undefined') return;
    const skipActive = () => {
      const active = (document as Document & { activeViewTransition?: { skipTransition?: () => void } }).activeViewTransition;
      active?.skipTransition?.();
    };
    document.addEventListener('pointerdown', skipActive, true);
    return () => document.removeEventListener('pointerdown', skipActive, true);
  }, []);

  // Browser Back/Forward restores the Next router state outside a React
  // transition, so the header's React <ViewTransition> does not start on its
  // own. Catch the popstate early, start a browser view transition to capture
  // the old header, then replay the same popstate inside the update callback so
  // Next restores the route and the old and new headers morph in place.
  // Tab and link clicks already run inside a React transition.
  useIsomorphicLayoutEffect(() => {
    if (typeof window === 'undefined' || typeof document.startViewTransition !== 'function') return;
    let replaying = false;
    const onPopState = (event: PopStateEvent) => {
      if (replaying) return;
      const state = event.state as { __NA?: boolean } | null;
      if (!state || !state.__NA) return;
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      event.stopImmediatePropagation();
      const path = window.location.pathname.replace(/^\/app(?=\/|$)/, '') || '/';
      const targetSurface =
        path === '/' ? 'today'
        : path.startsWith('/jobs') ? 'jobs'
        : path.startsWith('/meetings') ? 'meetings'
        : path.startsWith('/travel') ? 'travel'
        : path.startsWith('/calendar') ? 'calendar'
        : document.querySelector('[data-page-header]')?.getAttribute('data-header-surface') ?? 'today';
      document.startViewTransition(
        () => new Promise<void>((resolve) => {
          replaying = true;
          window.dispatchEvent(new PopStateEvent('popstate', { state }));
          replaying = false;
          const startedAt = performance.now();
          const waitForHeader = () => {
            const current = document.querySelector('[data-page-header]')?.getAttribute('data-header-surface');
            if (current === targetSurface || performance.now() - startedAt > 700) {
              resolve();
              return;
            }
            requestAnimationFrame(waitForHeader);
          };
          requestAnimationFrame(waitForHeader);
        })
      );
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // On phones, Today, Meetings and Calendar have no create button in the
  // body, so the frame carries their one capture control. The other surfaces
  // keep the create action in their own instrument and never show a second
  // floating copy. Desktop keeps Record inside the Meetings instrument.
  const captureLabel = primaryAction && primaryAction.label !== 'Dock it' ? primaryAction.label : 'Capture';
  const showSurfaceCapture =
    (pathname === '/' || pathname === '/meetings' || pathname === '/calendar') &&
    Boolean(session?.user?.id) &&
    Boolean(lens) &&
    Boolean(primaryAction);

  useEffect(() => {
    const refresh = () => setPrimaryAction(getDesktopPrimaryAction());
    refresh();
    return subscribeDesktopPrimaryAction(refresh);
  }, []);

  const gearContext = pathname.startsWith('/travel') ? 'travel' : pathname.startsWith('/jobs') ? 'jobs' : 'work';
  const mobileGear = session?.user?.id ? (
    <GearMenu context={gearContext} userId={session.user.id} />
  ) : null;

  // These pages already carry a gear menu: AppHeader on the settings pages.
  // The shell does not add a second one.

  // Admin owns its own layout, top bar and sidebar on desktop. It must not be
  // nested in the Dokkit app rail there. On phones it stays inside the mobile
  // frame so the permanent bottom dock remains available.
  if (isAdminRoute && isDesktop) {
    return <>{children}</>;
  }

  if (isStandaloneAuth) {
    return <div className="auth-standalone">{children}</div>;
  }

  // Signed-out desktop pages (login, welcome, reset) stand alone on the paper
  // background. They must never show the signed-in rail, settings or log out.
  // Phone keeps its existing frame so page padding and layout stay unchanged.
  if (!signedIn && isDesktop && (authReady || !hasSignedInHint)) {
    return <div className="auth-standalone">{children}</div>;
  }

  if (isDesktop) {
    return (
      <SurfaceHeaderSlotContext.Provider value={headerSlot}>
      <div className="desk-shell">
        <OfflineSyncBootstrap userId={session?.user?.id ?? null} />
        <PrimaryScreenPrefetcher />
        {/* Today has no create button in its body, so the shared capture control
            is its one way in. Jobs, Meetings and Travel keep the create action
            their instrument already carries. */}
        {showSurfaceCapture && pathname === '/' ? (
          <SurfaceCapture label={captureLabel} onOpen={requestCaptureOpen} />
        ) : null}
        <DesktopSidebar />
        <DeferredMount>
          {signedIn ? <DesktopCommandLayer /> : null}
        </DeferredMount>

        <div className="desk-main">
          {/* Fixed desktop slots keep the page body from moving when the
              timer, travel banner or Today header resolve after first paint. */}
          <div className="desk-status-chrome">
            <ActiveTimerBar />

            {session?.user?.id && (
              <>
                <TravelAwarenessBanner userId={session.user.id} />
                <OfflineStatusBar userId={session.user.id} />
              </>
            )}

            {session?.user?.id && (
              <AdminAnnouncementBanner accessToken={session.access_token ?? null} />
            )}
          </div>

          <DesktopContextStrip />

          <div className={`persistent-today-header-shell${isMainHeaderRoute ? ' persistent-today-header-shell--reserved' : ''}`}>
            <div className="surface-header-slot" ref={setHeaderSlot}>
              {pathname === '/' && (signedIn || hasSignedInHint) && headerProps ? (
                <TodayHeader
                  {...headerProps}
                />
              ) : null}
            </div>
          </div>

          <AppShell
            lens={lens ?? 'today'}
            dock={null}
          >
            <div
              className={`desk-main-body${pathname !== '/' && (pathname.startsWith('/jobs') || pathname.startsWith('/meetings') || pathname.startsWith('/travel')) ? ' desk-main-body--workspace' : ''}${showSurfaceCapture && pathname === '/' ? ' desk-main-body--capture' : ''}`}
              id="main-content"
              role="main"
            >
              <DeferredMount><TutorialCue /></DeferredMount>
              {pathname !== '/' && (pathname.startsWith('/jobs') || pathname.startsWith('/meetings') || pathname.startsWith('/travel')) ? (
                <DesktopWorkspace
                  surface={(pathname.startsWith('/jobs') ? 'jobs' : pathname.startsWith('/meetings') ? 'meetings' : 'travel') as DesktopWorkspaceSurface}
                  main={children}
                />
              ) : children}
            </div>
          </AppShell>
        </div>
        <DeferredMount>
          <TaskMoveUndoToast />
          <WalkthroughHost />
        </DeferredMount>
      </div>
      </SurfaceHeaderSlotContext.Provider>
    );
  }

  return (
    <SurfaceHeaderSlotContext.Provider value={headerSlot}>
    <div className={`experience-mobile-frame${showSurfaceCapture ? ' has-surface-capture' : ''}${isPhoneLandscape ? ' is-phone-landscape' : ''}`}>
      <OfflineSyncBootstrap userId={session?.user?.id ?? null} />
      <PrimaryScreenPrefetcher />
      <div className="experience-mobile-frame__signals" aria-label="Current status">
        <ActiveTimerBar />
        {session?.user?.id && <IncomingAttention />}
      </div>

      {showSurfaceCapture ? (
        <SurfaceCapture label={captureLabel} onOpen={requestCaptureOpen} />
      ) : null}
      <AppShell
        lens={mobileLens}
        dock={
          hasMobileDock ? (
            <SystemDock
              lens={mobileLens}
              settings={mobileGear}
              onAdd={isPhoneLandscape && showSurfaceCapture ? requestCaptureOpen : undefined}
              addLabel={isPhoneLandscape && showSurfaceCapture ? captureLabel : undefined}
            />
          ) : null
        }
      >
        <main
          id="main-content"
          data-today-unified-scroll={pathname === '/' ? 'true' : undefined}
          data-surface-capture={showSurfaceCapture ? 'true' : undefined}
          className="experience-mobile-frame__workspace"
        >
          <DeferredMount><TutorialCue /></DeferredMount>
          <div className="surface-header-slot instrument-shell__header-stack today-unified-scroll__header" ref={setHeaderSlot}>
            {pathname === '/' && session?.user?.id && headerProps ? (
              <TodayHeader {...headerProps} />
            ) : null}
          </div>
          {session?.user?.id ? <AdminAnnouncementBanner accessToken={session.access_token ?? null} /> : null}
          {session?.user?.id ? <TravelAwarenessBanner userId={session.user.id} /> : null}
          {session?.user?.id ? <OfflineStatusBar userId={session.user.id} /> : null}
          {children}
        </main>
      </AppShell>
      {!hasMobileDock && mobileGear ? (
        <div className="mobile-gear-slot" data-mobile-gear>
          {mobileGear}
        </div>
      ) : null}
      <DeferredMount>
        <TaskMoveUndoToast />
        <WalkthroughHost />
      </DeferredMount>
    </div>
    </SurfaceHeaderSlotContext.Provider>
  );
}
