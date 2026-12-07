'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { desktopWorkspaceReturnLabel, desktopWorkspaceReturnPath } from '@/lib/desktop/workspaceNavigation';
import { parseDesktopWorkspaceLayout, serializeDesktopWorkspaceLayout } from '@/lib/desktop/workspaceLayout';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';

export type DesktopWorkspaceSurface = 'jobs' | 'meetings' | 'travel';
export type DesktopWorkspaceRegion = 'navigator' | 'inspector';

type RegisterRegion = (region: DesktopWorkspaceRegion, content: ReactNode | null) => void;
type WorkspaceControls = {
  inspectorOpen: boolean;
  setInspectorOpen: (open: boolean) => void;
};
const DesktopWorkspaceRegionContext = createContext<RegisterRegion | null>(null);
const DesktopWorkspaceControlsContext = createContext<WorkspaceControls | null>(null);

export function useDesktopWorkspaceControls() {
  return useContext(DesktopWorkspaceControlsContext);
}

/**
 * Shared desktop object workspace.
 * Domain routes own records and actions; this frame owns pane geometry,
 * inspector visibility and the inspector width shared between surfaces.
 */
export default function DesktopWorkspace({
  surface,
  main,
  navigator,
  inspector,
  navigatorLabel,
  inspectorLabel,
}: {
  surface: DesktopWorkspaceSurface;
  main: ReactNode;
  navigator?: ReactNode;
  inspector?: ReactNode;
  navigatorLabel?: string;
  inspectorLabel?: string;
}) {
  const [registered, setRegistered] = useState<Partial<Record<DesktopWorkspaceRegion, ReactNode>>>({});
  const pathname = usePathname() || '/';
  const [returnPath, setReturnPath] = useState<string | null>(null);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setReturnPath(desktopWorkspaceReturnPath(params.get('workspaceFrom')));
  }, [pathname]);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [inspectorWidth, setInspectorWidth] = useState(344);
  const [layoutReady, setLayoutReady] = useState(false);

  useEffect(() => {
    try {
      const saved = parseDesktopWorkspaceLayout(
        window.sessionStorage.getItem('dokkit.desktop-workspace.layout.v1'),
      );
      if (saved) {
        setInspectorOpen(saved.inspectorOpen);
        setInspectorWidth(saved.inspectorWidth);
      }
    } catch {
      // Workspace layout is optional presentation state.
    }
    setLayoutReady(true);
  }, []);

  useEffect(() => {
    if (!layoutReady) return;
    try {
      window.sessionStorage.setItem(
        'dokkit.desktop-workspace.layout.v1',
        serializeDesktopWorkspaceLayout({ inspectorOpen, inspectorWidth }),
      );
    } catch {
      // Storage restrictions must not block workspace use.
    }
  }, [inspectorOpen, inspectorWidth, layoutReady]);
  const registerRegion = useCallback<RegisterRegion>((region, content) => {
    setRegistered((current) => {
      if (content === null) {
        if (!(region in current)) return current;
        const next = { ...current };
        delete next[region];
        return next;
      }
      if (current[region] === content) return current;
      return { ...current, [region]: content };
    });
  }, []);

  const navigatorContent = registered.navigator ?? navigator;
  const inspectorContent = registered.inspector ?? inspector;
  const hasInspector = Boolean(inspectorContent);
  const controls = useMemo(() => ({ inspectorOpen, setInspectorOpen }), [inspectorOpen]);

  function resizeFromPointer(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.type === 'pointerdown') {
      event.currentTarget.setPointerCapture(event.pointerId);
    } else if (event.type === 'pointermove' && event.buttons === 1) {
      const bounds = event.currentTarget.parentElement?.getBoundingClientRect();
      if (!bounds) return;
      setInspectorWidth(Math.max(300, Math.min(520, Math.round(bounds.right - event.clientX))));
    }
  }

  function resizeFromKeyboard(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const delta = event.key === 'ArrowLeft' ? 16 : -16;
    setInspectorWidth((current) => Math.max(300, Math.min(520, current + delta)));
  }

  return (
    <DesktopWorkspaceControlsContext.Provider value={controls}>
      <DesktopWorkspaceRegionContext.Provider value={registerRegion}>
        <div
          className="desk-workspace"
          data-workspace-surface={surface}
          data-has-navigator={navigatorContent ? 'true' : 'false'}
          data-has-inspector={hasInspector ? 'true' : 'false'}
          data-inspector-open={inspectorOpen && hasInspector ? 'true' : 'false'}
          style={{ '--desk-inspector-width': `${inspectorWidth}px` } as CSSProperties}
        >
          {navigatorContent ? (
            <aside className="desk-workspace__navigator" aria-label={navigatorLabel ?? `${surface} navigation`}>
              <div className="desk-workspace__region-scroll">{navigatorContent}</div>
            </aside>
          ) : null}

          <section className="desk-workspace__main" aria-label={`${surface} workspace`}>
            <div className="desk-workspace__region-scroll">
              {returnPath ? (
                <div className="desk-workspace__return">
                  <Link href={returnPath} aria-label={`Return to ${desktopWorkspaceReturnLabel(returnPath)}`}>
                    <span aria-hidden="true">←</span> Back to {desktopWorkspaceReturnLabel(returnPath)}
                  </Link>
                </div>
              ) : null}
              {hasInspector && !inspectorOpen ? (
                <div className="desk-workspace__main-tools">
                  <button
                    type="button"
                    className="desk-workspace__show-inspector"
                    onClick={() => setInspectorOpen(true)}
                    aria-controls="desk-workspace-inspector"
                  >
                    <span aria-hidden="true">▤</span>
                    Show context
                  </button>
                </div>
              ) : null}
              {main}
            </div>
          </section>

          {hasInspector ? (
            <>
              {inspectorOpen ? (
                <div
                  className="desk-workspace__resize"
                  role="separator"
                  aria-label="Resize context panel"
                  aria-orientation="vertical"
                  aria-valuemin={300}
                  aria-valuemax={520}
                  aria-valuenow={inspectorWidth}
                  tabIndex={0}
                  onPointerDown={resizeFromPointer}
                  onPointerMove={resizeFromPointer}
                  onPointerUp={(event) => {
                    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                      event.currentTarget.releasePointerCapture(event.pointerId);
                    }
                  }}
                  onKeyDown={resizeFromKeyboard}
                />
              ) : null}
              <aside
                className="desk-workspace__inspector"
                id="desk-workspace-inspector"
                aria-label={inspectorLabel ?? 'Contextual details'}
                hidden={!inspectorOpen}
              >
                <div className="desk-workspace__inspector-toolbar">
                  <span>CONTEXT</span>
                  <button
                    type="button"
                    onClick={() => setInspectorOpen(false)}
                    aria-label="Close context panel"
                    title="Close context panel"
                  >
                    <span aria-hidden="true">×</span>
                  </button>
                </div>
                <div className="desk-workspace__region-scroll">{inspectorContent}</div>
              </aside>
            </>
          ) : null}
        </div>
      </DesktopWorkspaceRegionContext.Provider>
    </DesktopWorkspaceControlsContext.Provider>
  );
}

/** Register a region from within the domain page rendered in the main canvas. */
export function DesktopWorkspaceSlot({
  region,
  children,
}: {
  region: DesktopWorkspaceRegion;
  children: ReactNode;
}) {
  const registerRegion = useContext(DesktopWorkspaceRegionContext);

  useEffect(() => {
    if (!registerRegion) return;
    registerRegion(region, children);
  }, [registerRegion, region, children]);

  useEffect(() => {
    if (!registerRegion) return;
    return () => registerRegion(region, null);
  }, [registerRegion, region]);

  return null;
}
