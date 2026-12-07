export type DesktopWorkspaceLayout = {
  inspectorOpen: boolean;
  inspectorWidth: number;
};

export const DEFAULT_DESKTOP_WORKSPACE_LAYOUT: DesktopWorkspaceLayout = {
  inspectorOpen: true,
  inspectorWidth: 344,
};

export function parseDesktopWorkspaceLayout(raw: string | null): DesktopWorkspaceLayout | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as {
      version?: unknown;
      inspectorOpen?: unknown;
      inspectorWidth?: unknown;
    };
    if (
      value.version !== 1 ||
      typeof value.inspectorOpen !== 'boolean' ||
      typeof value.inspectorWidth !== 'number' ||
      !Number.isFinite(value.inspectorWidth)
    ) return null;

    return {
      inspectorOpen: value.inspectorOpen,
      inspectorWidth: Math.max(300, Math.min(520, Math.round(value.inspectorWidth))),
    };
  } catch {
    return null;
  }
}

export function serializeDesktopWorkspaceLayout(layout: DesktopWorkspaceLayout): string {
  return JSON.stringify({
    version: 1,
    inspectorOpen: layout.inspectorOpen,
    inspectorWidth: Math.max(300, Math.min(520, Math.round(layout.inspectorWidth))),
  });
}
