import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DESKTOP_WORKSPACE_LAYOUT,
  parseDesktopWorkspaceLayout,
  serializeDesktopWorkspaceLayout,
} from '../workspaceLayout';

describe('desktop workspace layout persistence', () => {
  it('round-trips inspector visibility and width', () => {
    const value = { inspectorOpen: false, inspectorWidth: 416 };
    expect(parseDesktopWorkspaceLayout(serializeDesktopWorkspaceLayout(value))).toEqual(value);
  });

  it('clamps persisted widths to supported bounds', () => {
    expect(parseDesktopWorkspaceLayout(JSON.stringify({
      version: 1, inspectorOpen: true, inspectorWidth: 900,
    }))?.inspectorWidth).toBe(520);
    expect(parseDesktopWorkspaceLayout(JSON.stringify({
      version: 1, inspectorOpen: false, inspectorWidth: 120,
    }))?.inspectorWidth).toBe(300);
  });

  it('rejects malformed or incompatible layout snapshots', () => {
    expect(parseDesktopWorkspaceLayout(null)).toBeNull();
    expect(parseDesktopWorkspaceLayout('{')).toBeNull();
    expect(parseDesktopWorkspaceLayout(JSON.stringify({
      version: 2, inspectorOpen: true, inspectorWidth: 344,
    }))).toBeNull();
    expect(parseDesktopWorkspaceLayout(JSON.stringify({
      version: 1, inspectorOpen: 'false', inspectorWidth: 344,
    }))).toBeNull();
    expect(DEFAULT_DESKTOP_WORKSPACE_LAYOUT).toEqual({
      inspectorOpen: true,
      inspectorWidth: 344,
    });
  });
});
