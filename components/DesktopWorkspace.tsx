'use client';

import type { ReactNode } from 'react';

export type DesktopWorkspaceSurface = 'jobs' | 'meetings' | 'travel';

/**
 * Shared desktop object workspace.
 *
 * The shell owns the global product rail. Each domain surface supplies the
 * optional object navigator and inspector while retaining its own domain
 * components and data ownership. Mobile continues to use its existing route
 * composition and does not mount this component.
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
  return (
    <div
      className="desk-workspace"
      data-workspace-surface={surface}
      data-has-navigator={navigator ? 'true' : 'false'}
      data-has-inspector={inspector ? 'true' : 'false'}
    >
      {navigator ? (
        <aside className="desk-workspace__navigator" aria-label={navigatorLabel ?? `${surface} navigation`}>
          <div className="desk-workspace__region-scroll">{navigator}</div>
        </aside>
      ) : null}

      <section className="desk-workspace__main" aria-label={`${surface} workspace`}>
        <div className="desk-workspace__region-scroll">{main}</div>
      </section>

      {inspector ? (
        <aside className="desk-workspace__inspector" aria-label={inspectorLabel ?? 'Contextual details'}>
          <div className="desk-workspace__region-scroll">{inspector}</div>
        </aside>
      ) : null}
    </div>
  );
}
