// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  push: vi.fn(),
}));

const FOLDER = 'application/vnd.google-apps.folder';

vi.mock('@/lib/supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'token-1' } } }),
      getUser: async () => ({ data: { user: { id: 'user-1' } } }),
    },
    from: (...args: unknown[]) => mocks.from(...args),
  },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }) }));

import JobsDriveRegister from '@/components/jobs/JobsDriveRegister';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function tableChain(data: unknown[]) {
  const chain: Record<string, unknown> = {};
  chain.select = () => chain;
  chain.eq = () => chain;
  chain.order = () => Promise.resolve({ data, error: null });
  chain.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
    Promise.resolve({ data, error: null }).then(resolve, reject);
  return chain;
}

function jsonResponse(payload: unknown) {
  return { ok: true, status: 200, json: async () => payload };
}

const ROOT = { id: 'root-row', name: 'Main root', connection_id: 'conn-1', folder_id: 'root-folder', location_kind: 'my_drive' };

function stubRegister(items: Array<Record<string, unknown>>) {
  mocks.from.mockImplementation((table: string) => {
    if (table === 'drive_roots') return tableChain([ROOT]);
    return tableChain([]);
  });
  const browseBodies: Array<Record<string, unknown>> = [];
  vi.stubGlobal('fetch', vi.fn(async (input: unknown, init?: { body?: string }) => {
    const url = String(input);
    if (url.includes('/api/auth/google-drive/status')) {
      return jsonResponse({ connections: [{ id: 'conn-1', connected_email: 'owner@example.com', connection_status: 'connected' }] });
    }
    if (url.includes('/api/drive/browse')) {
      const body = JSON.parse(init?.body || '{}') as Record<string, unknown>;
      browseBodies.push(body);
      return jsonResponse({ items });
    }
    return jsonResponse({});
  }));
  return browseBodies;
}

describe('Jobs Drive register folder listing', () => {
  it('lists direct folders from the picked root without deep folder navigation', async () => {
    const browseBodies = stubRegister([
      { id: 'nested-folder', name: 'Projects', mimeType: FOLDER, modifiedTime: null },
    ]);

    render(<JobsDriveRegister />);
    fireEvent.click(await screen.findByRole('button', { name: /Main root/ }));

    expect(await screen.findByText('Projects')).toBeTruthy();
    expect(browseBodies).toEqual([{ rootId: 'root-row', connectionId: 'conn-1' }]);
    expect(screen.queryByRole('button', { name: 'Open folder Projects' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Up/ })).toBeNull();
    expect(screen.queryByRole('navigation', { name: /Folder path/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Create Job' })).toBeTruthy();
    expect(screen.getAllByRole('link', { name: /in Google Drive/ }).length).toBeGreaterThan(0);
  });

  it('tells the user to pick an empty folder in the picker instead of claiming no subfolders', async () => {
    stubRegister([]);

    render(<JobsDriveRegister />);
    fireEvent.click(await screen.findByRole('button', { name: /Main root/ }));

    expect(await screen.findByText('No folders here. Pick a folder in Google Drive.')).toBeTruthy();
    expect(screen.queryByText('No folders show here. Pick a folder at any depth in the Google Picker to add it as a root.')).toBeNull();
    expect(screen.queryByText('No subfolders in this root.')).toBeNull();
    expect(screen.queryByRole('button', { name: /Up/ })).toBeNull();
  });
});
