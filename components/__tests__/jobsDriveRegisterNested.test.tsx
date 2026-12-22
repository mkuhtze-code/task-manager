// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

const CHILDREN: Record<string, Array<{ id: string; name: string; mimeType: string; modifiedTime: string | null }>> = {
  root: [{ id: 'lvl1', name: 'Projects', mimeType: FOLDER, modifiedTime: null }],
  lvl1: [{ id: 'lvl2', name: '2026', mimeType: FOLDER, modifiedTime: null }],
  lvl2: [{ id: 'lvl3', name: 'Job 12', mimeType: FOLDER, modifiedTime: null }],
  lvl3: [],
};

describe('Jobs Drive register folder browsing', () => {
  it('opens folders several levels down and walks back up through the path and Up', async () => {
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
        const key = body.rootId ? 'root' : String(body.folderId);
        return jsonResponse({ items: CHILDREN[key] ?? [] });
      }
      return jsonResponse({});
    }));

    render(<JobsDriveRegister />);
    const rootButton = await screen.findByRole('button', { name: /Main root/ });
    fireEvent.click(rootButton);

    // Level 1 from the saved root.
    const projects = await screen.findByRole('button', { name: 'Open folder Projects' });
    expect(browseBodies[0]).toMatchObject({ rootId: 'root-row', connectionId: 'conn-1' });

    // Level 2: open Projects.
    fireEvent.click(projects);
    const year = await screen.findByRole('button', { name: 'Open folder 2026' });
    expect(browseBodies[1]).toMatchObject({ folderId: 'lvl1', connectionId: 'conn-1' });

    // Level 3: open 2026.
    fireEvent.click(year);
    const jobFolder = await screen.findByRole('button', { name: 'Open folder Job 12' });
    expect(browseBodies[2]).toMatchObject({ folderId: 'lvl2', connectionId: 'conn-1' });

    // A folder at depth 3 can create a Job directly.
    expect(screen.getByRole('button', { name: 'Create Job' })).toBeTruthy();

    // Level 4: open the Job folder.
    fireEvent.click(jobFolder);
    await screen.findByText('No subfolders in this folder.');
    expect(browseBodies[3]).toMatchObject({ folderId: 'lvl3', connectionId: 'conn-1' });

    const path = screen.getByRole('navigation', { name: 'Folder path in Main root' });
    expect(path.textContent).toContain('Main root');
    expect(path.textContent).toContain('Projects');
    expect(path.textContent).toContain('2026');
    expect(path.textContent).toContain('Job 12');

    // Up walks back one folder and reuses the loaded list.
    fireEvent.click(screen.getByRole('button', { name: /Up/ }));
    await screen.findByRole('button', { name: 'Open folder Job 12' });
    expect(screen.getByRole('navigation', { name: 'Folder path in Main root' }).textContent).not.toContain('Job 12');
    expect(browseBodies).toHaveLength(4);

    // The path line walks straight back to any parent.
    fireEvent.click(screen.getByRole('button', { name: 'Projects' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Open folder 2026' })).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Open folder 2026' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Main root' }));
    await screen.findByRole('button', { name: 'Open folder Projects' });
    expect(screen.queryByRole('button', { name: /Up/ })).toBeNull();
  });
});
