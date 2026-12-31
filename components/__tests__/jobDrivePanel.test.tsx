// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const confirmMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/ui/confirm', () => ({ requestConfirm: confirmMock }));

const FOLDER = 'application/vnd.google-apps.folder';
const JOB_ID = 'job-1';

vi.mock('@/lib/supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { access_token: 'token-1' } } }),
    },
  },
}));

import JobDrivePanel from '@/components/jobs/JobDrivePanel';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  confirmMock.mockReset();
  confirmMock.mockResolvedValue(true);
});

function jsonResponse(payload: unknown, ok = true) {
  return { ok, status: ok ? 200 : 400, json: async () => payload };
}

const CONNECTION = { id: 'conn1', connected_email: 'mkuhtze@gmail.com', connection_status: 'connected' };
const LINK = {
  id: 'dl1', connection_id: 'conn1', root_id: 'root1', template_id: null,
  drive_folder_id: 'folder1', drive_id: null, folder_name: 'Test Job 1 folder',
  link_mode: 'existing', applied_template_version: null, last_verified_at: '2026-03-01T10:00:00.000Z',
};
const PREVIEW = {
  route: { ruleId: 'rule1', rootId: 'root1', templateId: 'tpl1' },
  root: { id: 'root1', name: 'Dokkit Jobs', location_kind: 'my_drive' },
  template: { id: 'tpl1', name: 'Extension', version: 2 },
  jobFolderName: 'Test Job 1',
  folders: [
    { key: 'plans', name: 'Plans', path: [] },
    { key: 'orders', name: 'Orders', path: [] },
  ],
  validation: { valid: true, errors: [] },
  roots: [{ id: 'root1', name: 'Dokkit Jobs', location_kind: 'my_drive' }],
  templates: [{ id: 'tpl1', name: 'Extension', version: 2, folder_count: 2 }],
};
const ITEMS = [
  { id: 'sub1', name: 'Plans', mimeType: FOLDER, modifiedTime: '2026-03-01T10:00:00.000Z', size: null, webViewLink: null },
  { id: 'file1', name: 'quote.pdf', mimeType: 'application/pdf', modifiedTime: '2026-03-01T11:00:00.000Z', size: '204800', webViewLink: 'https://drive.google.com/file/d/file1/view' },
];

function stubDriveFetch(options: {
  links?: unknown[];
  connections?: unknown[];
  linkError?: string;
  requests?: Array<{ url: string; method: string; body: Record<string, unknown> }>;
}) {
  const requests = options.requests ?? [];
  vi.stubGlobal('fetch', vi.fn(async (input: unknown, init?: { method?: string; body?: string }) => {
    const url = String(input);
    const method = init?.method || 'GET';
    const body = init?.body ? JSON.parse(init.body) as Record<string, unknown> : {};
    requests.push({ url, method, body });
    if (url.includes('/drive-link')) {
      if (method === 'GET') {
        if (options.linkError) return jsonResponse({ error: options.linkError }, false);
        return jsonResponse({ links: options.links ?? [], connections: options.connections ?? [CONNECTION] });
      }
      return jsonResponse({ ok: true });
    }
    if (url.includes('/drive-provision')) return jsonResponse(PREVIEW);
    if (url.includes('/api/drive/browse')) return jsonResponse({ items: ITEMS });
    if (url.includes('/api/auth/google-drive/picker-token')) return jsonResponse({ accessToken: 'picker-token', apiKey: 'api-key', appId: '123' });
    return jsonResponse({});
  }));
  return requests;
}

describe('JobDrivePanel states', () => {
  it('shows a clear not-linked state, hides create settings until chosen, and uses a short summary', async () => {
    stubDriveFetch({ links: [], connections: [CONNECTION] });
    render(<JobDrivePanel jobId={JOB_ID} />);

    await screen.findByText('No Drive folder linked');
    expect(screen.getByRole('button', { name: 'Link existing folder' })).toBeTruthy();
    const createButton = screen.getByRole('button', { name: "Create this job's folder" });
    expect(screen.queryByLabelText('Drive root')).toBeNull();
    expect(screen.queryByLabelText('Folder layout')).toBeNull();
    expect(screen.queryByLabelText('Google account')).toBeNull();
    expect(screen.queryByText(/Matched by your routing rules/)).toBeNull();
    expect(screen.getByText('Drive files')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'About Google Drive files' }));
    expect(screen.getByRole('dialog', { name: 'About Google Drive files' }).textContent).toContain(
      'Dokkit does not move or delete Drive files.',
    );
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });

    fireEvent.click(createButton);
    await screen.findByText('Folders: Plans, Orders');
    expect(screen.getByText('Dokkit Jobs')).toBeTruthy();
    expect(screen.getByText('Extension · v2')).toBeTruthy();
    expect(screen.queryByLabelText('Drive root')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getByLabelText('Drive root')).toBeTruthy();
    expect(screen.getByLabelText('Folder layout')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create Job folder' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
  });

  it('shows a clear linked state with one Open in Drive link, contents, Refresh, and quiet unlink', async () => {
    const requests = stubDriveFetch({ links: [LINK], connections: [CONNECTION] });
    confirmMock.mockResolvedValueOnce(true);
    render(<JobDrivePanel jobId={JOB_ID} />);

    await screen.findByText('Drive folder linked');
    expect(screen.getByText('Test Job 1 folder')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Open in Drive' })).toHaveLength(1);
    expect(screen.queryByRole('link', { name: 'Open folder in Drive' })).toBeNull();
    await screen.findByRole('button', { name: 'Open folder Plans' });
    expect(screen.getByText('Folder contents')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy();
    expect(screen.queryByLabelText('Google account')).toBeNull();
    expect(screen.queryByText('Link existing folder')).toBeNull();

    fireEvent.click(screen.getByText('Folder options'));
    fireEvent.click(screen.getByRole('button', { name: 'Unlink' }));
    await waitFor(() => expect(requests.some((request) => request.method === 'DELETE' && request.body.linkId === 'dl1')).toBe(true));
    expect(confirmMock).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('Remove the link') }));
  });

  it('keeps the account choice only when more than one Google account is connected', async () => {
    const second = { id: 'conn2', connected_email: 'other@example.com', connection_status: 'connected' };
    stubDriveFetch({ links: [], connections: [CONNECTION, second] });
    render(<JobDrivePanel jobId={JOB_ID} />);

    await screen.findByText('No Drive folder linked');
    const select = screen.getByLabelText('Google account') as HTMLSelectElement;
    expect(select.value).toBe('conn1');
    expect(screen.getByRole('option', { name: 'other@example.com' })).toBeTruthy();
  });

  it('opens Google Picker and links a folder picked at any depth', async () => {
    const requests = stubDriveFetch({ links: [], connections: [CONNECTION] });
    const existing = document.createElement('script');
    existing.dataset.googlePicker = 'true';
    document.head.appendChild(existing);
    let pickerCallback: ((data: unknown) => void) | null = null;
    const docsView = { setSelectFolderEnabled: () => docsView, setIncludeFolders: () => docsView, setMimeTypes: () => docsView };
    const builder = {
      addView: () => builder,
      enableFeature: () => builder,
      setOAuthToken: () => builder,
      setDeveloperKey: () => builder,
      setAppId: () => builder,
      setCallback: (callback: (data: unknown) => void) => { pickerCallback = callback; return builder; },
      build: () => ({ setVisible: () => { pickerCallback?.({ action: 'picked', docs: [{ id: 'depth-3-folder' }] }); } }),
    };
    const pickerWindow = window as unknown as {
      gapi: { load: (name: string, options: { callback: () => void }) => void };
      google: {
        picker: {
          PickerBuilder: new () => typeof builder;
          DocsView: new () => typeof docsView;
          ViewId: { FOLDERS: string };
          Feature: { SUPPORTS_DRIVES: string };
          Action: { PICKED: string; CANCEL: string };
        };
      };
    };
    pickerWindow.gapi = { load: (_name, options) => options.callback() };
    pickerWindow.google = {
      picker: {
        PickerBuilder: function PickerBuilder() { return builder; } as unknown as new () => typeof builder,
        DocsView: function DocsView() { return docsView; } as unknown as new () => typeof docsView,
        ViewId: { FOLDERS: 'folders' },
        Feature: { SUPPORTS_DRIVES: 'supports-drives' },
        Action: { PICKED: 'picked', CANCEL: 'cancel' },
      },
    };

    render(<JobDrivePanel jobId={JOB_ID} />);
    await screen.findByText('No Drive folder linked');
    fireEvent.click(screen.getByRole('button', { name: 'Link existing folder' }));
    await waitFor(() => expect(requests.some((request) => request.url.includes('/picker-token') && request.method === 'POST')).toBe(true));
    await waitFor(() => expect(requests.some((request) => (
      request.url.includes('/drive-link') && request.method === 'POST'
      && request.body.folderId === 'depth-3-folder' && request.body.connectionId === 'conn1'
    ))).toBe(true));
    existing.remove();
    delete (pickerWindow as { gapi?: unknown }).gapi;
    delete (pickerWindow as { google?: unknown }).google;
  });

  it('shows a quiet error with Retry when Drive links fail to load', async () => {
    let fail = true;
    vi.stubGlobal('fetch', vi.fn(async (input: unknown) => {
      const url = String(input);
      if (url.includes('/drive-link')) {
        if (fail) return jsonResponse({ error: 'Drive links could not be loaded.' }, false);
        return jsonResponse({ links: [], connections: [CONNECTION] });
      }
      if (url.includes('/drive-provision')) return jsonResponse(PREVIEW);
      return jsonResponse({});
    }));
    render(<JobDrivePanel jobId={JOB_ID} />);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Drive links could not be loaded.');
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByText('No Drive folder linked');
  });
});
