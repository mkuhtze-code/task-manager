'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

export type DesktopWorkspaceSurface = 'jobs' | 'meetings' | 'travel';
export type DesktopWorkspaceRegion = 'navigator' | 'inspector';

type RegisterRegion = (region: DesktopWorkspaceRegion, content: ReactNode | null) => void;
const DesktopWorkspaceRegionContext = createContext<RegisterRegion | null>(null);

/**
 * Shared desktop object workspace.
 *
 * The shell owns the global product rail. A domain page registers its
 * navigator and inspector from inside the normal route tree; domain data,
 * selection and actions therefore remain owned by that page.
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

  return (
    <DesktopWorkspaceRegionContext.Provider value={registerRegion}>
      <div
        className="desk-workspace"
        data-workspace-surface={surface}
        data-has-navigator={navigatorContent ? 'true' : 'false'}
        data-has-inspector={inspectorContent ? 'true' : 'false'}
      >
        {navigatorContent ? (
          <aside className="desk-workspace__navigator" aria-label={navigatorLabel ?? `${surface} navigation`}>
            <div className="desk-workspace__region-scroll">{navigatorContent}</div>
          </aside>
        ) : null}

        <section className="desk-workspace__main" aria-label={`${surface} workspace`}>
          <div className="desk-workspace__region-scroll">{main}</div>
        </section>

        {inspectorContent ? (
          <aside className="desk-workspace__inspector" aria-label={inspectorLabel ?? 'Contextual details'}>
            <div className="desk-workspace__region-scroll">{inspectorContent}</div>
          </aside>
        ) : null}
      </div>
    </DesktopWorkspaceRegionContext.Provider>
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
